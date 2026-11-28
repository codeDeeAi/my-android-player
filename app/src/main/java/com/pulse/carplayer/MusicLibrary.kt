package com.pulse.carplayer

import android.content.ContentUris
import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

data class Track(
    val id: String,
    val title: String,
    val artist: String,
    val album: String,
    val durationMs: Long,
)

/**
 * Finds music in two places:
 *  1. MediaStore — everything Android has indexed (internal storage, SD, most USB sticks).
 *  2. Folders the user picked with the system folder picker, for head units whose
 *     media scanner skips USB drives.
 */
object MusicLibrary {
    private const val TAG = "MusicLibrary"
    private val AUDIO_EXT = setOf("mp3", "m4a", "aac", "flac", "ogg", "oga", "opus", "wav", "wma", "amr", "mka")

    fun scan(context: Context, folders: Set<String>): List<Track> {
        val out = LinkedHashMap<String, Track>()
        try {
            scanMediaStore(context).forEach { out[it.id] = it }
        } catch (e: Exception) {
            Log.w(TAG, "MediaStore scan failed", e)
        }
        for (f in folders) {
            try {
                scanTree(context, Uri.parse(f)).forEach { out.putIfAbsent(it.id, it) }
            } catch (e: Exception) {
                Log.w(TAG, "Folder scan failed: $f", e)
            }
        }
        Log.i(TAG, "scan: ${out.size} tracks (folders=${folders.size})")
        return out.values.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.title })
    }

    private fun scanMediaStore(context: Context): List<Track> {
        val list = ArrayList<Track>()
        val projection = arrayOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.DISPLAY_NAME,
        )
        // Skip ringtones/notification/alarm sounds, but keep files the scanner left unflagged
        // (some head-unit scanners leave IS_MUSIC and DURATION empty for USB files).
        val m = MediaStore.Audio.Media.IS_MUSIC
        val selection = "COALESCE(${MediaStore.Audio.Media.IS_RINGTONE}, 0) = 0" +
            " AND COALESCE(${MediaStore.Audio.Media.IS_NOTIFICATION}, 0) = 0" +
            " AND COALESCE(${MediaStore.Audio.Media.IS_ALARM}, 0) = 0" +
            " AND ($m != 0 OR $m IS NULL OR ${MediaStore.Audio.Media.DURATION} >= 45000)"
        context.contentResolver.query(
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, projection, selection, null, null,
        )?.use { c ->
            val idCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
            val tCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
            val arCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
            val alCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
            val dCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
            val nCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)
            while (c.moveToNext()) {
                val uri = ContentUris.withAppendedId(
                    MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, c.getLong(idCol),
                )
                var title = c.getString(tCol)?.takeIf { it.isNotBlank() }
                    ?: c.getString(nCol)?.substringBeforeLast('.') ?: "Unknown"
                var artist = cleanTag(c.getString(arCol))
                // Untagged files: fall back to the "Artist - Title.mp3" naming convention.
                if (artist.isEmpty() && title.contains(" - ")) {
                    artist = title.substringBefore(" - ").trim()
                    title = title.substringAfter(" - ").trim()
                }
                list += Track(
                    id = uri.toString(),
                    title = title,
                    artist = artist,
                    album = cleanTag(c.getString(alCol)),
                    durationMs = c.getLong(dCol),
                )
            }
        }
        return list
    }

    private fun scanTree(context: Context, tree: Uri): List<Track> {
        val list = ArrayList<Track>()
        val rootId = DocumentsContract.getTreeDocumentId(tree)
        val pending = ArrayDeque<String>().apply { add(rootId) }
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
        )
        var visited = 0
        while (pending.isNotEmpty() && visited < 5000) {
            val docId = pending.removeFirst()
            visited++
            val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId)
            context.contentResolver.query(children, projection, null, null, null)?.use { c ->
                while (c.moveToNext()) {
                    val id = c.getString(0)
                    val name = c.getString(1) ?: continue
                    val mime = c.getString(2) ?: ""
                    if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                        pending.add(id)
                    } else if (mime.startsWith("audio/") || name.substringAfterLast('.', "").lowercase() in AUDIO_EXT) {
                        val uri = DocumentsContract.buildDocumentUriUsingTree(tree, id)
                        val base = name.substringBeforeLast('.')
                        // "Artist - Title.mp3" is the most common naming on USB sticks.
                        val parts = base.split(" - ", limit = 2)
                        list += if (parts.size == 2) {
                            Track(uri.toString(), parts[1].trim(), parts[0].trim(), "", 0)
                        } else {
                            Track(uri.toString(), base, "", "", 0)
                        }
                    }
                }
            }
        }
        return list
    }

    private fun cleanTag(s: String?): String =
        if (s == null || s == "<unknown>") "" else s

    fun toJson(tracks: List<Track>): String {
        val arr = JSONArray()
        tracks.forEachIndexed { i, t ->
            arr.put(
                JSONObject()
                    .put("i", i)
                    .put("id", t.id)
                    .put("title", t.title)
                    .put("artist", t.artist)
                    .put("album", t.album)
                    .put("dur", t.durationMs),
            )
        }
        return arr.toString()
    }
}
