package com.xo.axdio.party

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi

/**
 * The player as everything outside the app sees it: the notification, lock screen, headphones, the car, the widget and
 * the account's other devices. In a listening party their buttons are the party's (for everyone, when you may), and
 * otherwise they work as always. [Party] itself moves the real player underneath.
 */
@OptIn(UnstableApi::class)
class PartyPlayer(p: Player) : ForwardingPlayer(p) {
    private val on get() = Party.active

    override fun play() { if (on) Party.play() else super.play() }
    override fun pause() { if (on) Party.pause() else super.pause() }
    override fun setPlayWhenReady(v: Boolean) { if (on) { if (v) Party.play() else Party.pause() } else super.setPlayWhenReady(v) }
    override fun stop() { if (on) Party.hold() else super.stop() }
    override fun prepare() { if (!on || playbackState == Player.STATE_IDLE) super.prepare() }

    override fun seekTo(positionMs: Long) { if (on) Party.seek(positionMs / 1000.0) else super.seekTo(positionMs) }
    override fun seekTo(index: Int, positionMs: Long) {
        if (!on) super.seekTo(index, positionMs)
        else if (index == currentMediaItemIndex) Party.seek(if (positionMs == C.TIME_UNSET) 0.0 else positionMs / 1000.0)
        else Party.jumpAt(index)
    }
    override fun seekToDefaultPosition() { if (on) Party.seek(0.0) else super.seekToDefaultPosition() }
    override fun seekToDefaultPosition(index: Int) { if (on) { if (index == currentMediaItemIndex) Party.seek(0.0) else Party.jumpAt(index) } else super.seekToDefaultPosition(index) }
    override fun seekBack() { if (on) Party.seek((currentPosition - seekBackIncrement).coerceAtLeast(0) / 1000.0) else super.seekBack() }
    override fun seekForward() { if (on) Party.seek((currentPosition + seekForwardIncrement) / 1000.0) else super.seekForward() }
    override fun seekToNext() { if (on) Party.next() else super.seekToNext() }
    override fun seekToNextMediaItem() { if (on) Party.next() else super.seekToNextMediaItem() }
    override fun seekToPrevious() { if (on) Party.prev() else super.seekToPrevious() }
    override fun seekToPreviousMediaItem() { if (on) Party.prev() else super.seekToPreviousMediaItem() }

    override fun setMediaItem(item: MediaItem) { if (on) Party.playRel(item.mediaId) else super.setMediaItem(item) }
    override fun setMediaItem(item: MediaItem, startPositionMs: Long) { if (on) Party.playRel(item.mediaId) else super.setMediaItem(item, startPositionMs) }
    override fun setMediaItem(item: MediaItem, resetPosition: Boolean) { if (on) Party.playRel(item.mediaId) else super.setMediaItem(item, resetPosition) }
    override fun setMediaItems(items: MutableList<MediaItem>) { if (on) items.firstOrNull()?.let { Party.playRel(it.mediaId) } else super.setMediaItems(items) }
    override fun setMediaItems(items: MutableList<MediaItem>, resetPosition: Boolean) { if (on) items.firstOrNull()?.let { Party.playRel(it.mediaId) } else super.setMediaItems(items, resetPosition) }
    override fun setMediaItems(items: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long) {
        if (on) (items.getOrNull(startIndex) ?: items.firstOrNull())?.let { Party.playRel(it.mediaId) } else super.setMediaItems(items, startIndex, startPositionMs)
    }
    override fun addMediaItem(item: MediaItem) { if (on) Party.addRels(listOf(item.mediaId), false) else super.addMediaItem(item) }
    override fun addMediaItem(index: Int, item: MediaItem) { if (on) Party.addRels(listOf(item.mediaId), index <= currentMediaItemIndex + 1) else super.addMediaItem(index, item) }
    override fun addMediaItems(items: MutableList<MediaItem>) { if (on) Party.addRels(items.map { it.mediaId }, false) else super.addMediaItems(items) }
    override fun addMediaItems(index: Int, items: MutableList<MediaItem>) { if (on) Party.addRels(items.map { it.mediaId }, index <= currentMediaItemIndex + 1) else super.addMediaItems(index, items) }
    override fun removeMediaItem(index: Int) { if (on) Party.removeAt(index) else super.removeMediaItem(index) }
    override fun removeMediaItems(from: Int, to: Int) { if (!on) super.removeMediaItems(from, to) else if (to == from + 1) Party.removeAt(from) }
    override fun moveMediaItem(from: Int, to: Int) { if (on) Party.moveAt(from, to) else super.moveMediaItem(from, to) }
    override fun moveMediaItems(from: Int, to: Int, newIndex: Int) { if (!on) super.moveMediaItems(from, to, newIndex) }
    override fun replaceMediaItem(index: Int, item: MediaItem) { if (!on) super.replaceMediaItem(index, item) }
    override fun replaceMediaItems(from: Int, to: Int, items: MutableList<MediaItem>) { if (!on) super.replaceMediaItems(from, to, items) }
    override fun clearMediaItems() { if (!on) super.clearMediaItems() }

    // The party has one order, and everyone hears it at the same speed.
    override fun setShuffleModeEnabled(v: Boolean) { if (!on) super.setShuffleModeEnabled(v) }
    override fun setRepeatMode(mode: Int) { if (!on) super.setRepeatMode(mode) }
    override fun setPlaybackSpeed(speed: Float) { if (!on) super.setPlaybackSpeed(speed) }
    override fun setPlaybackParameters(p: PlaybackParameters) { if (!on) super.setPlaybackParameters(p) }
}
