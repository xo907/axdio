package com.xo.axdio.playback

import kotlin.random.Random

/**
 * Smarter shuffle (Settings → Playback, on by default), the same as the web player's: a random order where songs by
 * the same artist, and from the same album, are spread out over the whole list instead of bunching up, and songs the
 * listener usually skips tend to come later. Each artist's songs get evenly spaced places from a random starting point
 * (a little jitter so it doesn't look regular); within an artist the albums are spread the same way. A song's skip
 * rate (skips / skips + plays) moves it later. With the setting off it's a plain random order.
 */
object SmartShuffle {
    /** A song in the list: who it's by and what album (empty when unknown), and how often it's skipped (0..1). */
    data class Song(val artist: String, val album: String, val skipRate: Double = 0.0)

    /** How often a song is skipped, from its skip and play counts. */
    fun skipRate(skips: Int, plays: Int): Double = if (skips <= 0) 0.0 else skips.toDouble() / (skips + plays.coerceAtLeast(0) + 1)

    /** Every position of [songs] once, in shuffled order, [first] (when it's a position) first. */
    fun order(songs: List<Song>, first: Int = -1, smart: Boolean = true, rand: Random = Random.Default): IntArray {
        val head = first.takeIf { it in songs.indices }
        val rest = songs.indices.filter { it != head }
        val out = if (!smart || rest.size < 3) rest.shuffled(rand) else spreadOut(songs, rest, rand)
        return (listOfNotNull(head) + out).toIntArray()
    }

    private class Item(val i: Int, val artist: String, val album: String, val rate: Double, val r: Double)

    private fun spreadOut(songs: List<Song>, rest: List<Int>, rand: Random): List<Int> {
        val items = rest.map { i ->
            val s = songs[i]
            val a = s.artist.trim().lowercase().ifEmpty { "\u0000$i" }
            Item(i, a, s.album.trim().lowercase().ifEmpty { "\u0000$i" }, s.skipRate.coerceIn(0.0, 1.0), rand.nextDouble())
        }
        val placed = ArrayList<Pair<Int, Double>>(items.size)
        items.groupBy { it.artist }.values.forEach { list ->
            // Inside one artist: albums spread out, an album's songs in random order (often-skipped ones later).
            val sorted = list.sortedBy { it.r + it.rate * .4 }
            val byAlbum = ArrayList<Pair<Item, Double>>(sorted.size)
            sorted.groupBy { it.album }.values.forEach { al ->
                val off = rand.nextDouble()
                al.forEachIndexed { j, x -> byAlbum += x to (j + off + (rand.nextDouble() - .5) * .3) / al.size }
            }
            val inArtist = byAlbum.sortedBy { it.second }.map { it.first }
            val n = inArtist.size; val off = rand.nextDouble()
            inArtist.forEachIndexed { j, x -> placed += x.i to (j + off + (rand.nextDouble() - .5) * .3) / n + x.rate * .15 * rand.nextDouble() }
        }
        return placed.sortedBy { it.second }.map { it.first }
    }
}
