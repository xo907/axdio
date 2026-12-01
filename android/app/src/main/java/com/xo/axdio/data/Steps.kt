package com.xo.axdio.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class StepState { PENDING, RUNNING, DONE, FAILED }

/** One step of something the app is doing, as shown to the listener (see StatusSteps). */
data class Step(
    val id: String,
    val label: String,
    val state: StepState = StepState.PENDING,
    val detail: String = "",
    val progress: Float? = null,        // 0..1 when the amount of work is known
    val startedAt: Long = 0,
    val endedAt: Long? = null,
    val slowAfterMs: Long = 0,          // after this long, `slowNote` is shown too
    val slowNote: String = "",
)

/** A list of steps that change as work goes on; safe to update from any thread. */
class Steps(initial: List<Step> = emptyList()) {
    private val _flow = MutableStateFlow(initial)
    val flow: StateFlow<List<Step>> = _flow.asStateFlow()
    val value get() = _flow.value

    fun set(steps: List<Step>) { _flow.value = steps }

    private fun change(id: String, f: (Step) -> Step) = synchronized(this) {
        _flow.value = _flow.value.map { if (it.id == id) f(it) else it }
    }

    fun start(id: String, detail: String = "") = change(id) { it.copy(state = StepState.RUNNING, detail = detail, startedAt = System.currentTimeMillis(), endedAt = null, progress = null) }
    fun update(id: String, detail: String, progress: Float? = null) = change(id) { it.copy(detail = detail, progress = progress) }
    fun done(id: String, detail: String = "") = change(id) { it.copy(state = StepState.DONE, detail = detail, progress = null, endedAt = System.currentTimeMillis(), startedAt = it.startedAt.takeIf { s -> s > 0 } ?: System.currentTimeMillis()) }
    fun fail(id: String, detail: String) = change(id) { it.copy(state = StepState.FAILED, detail = detail, progress = null, endedAt = System.currentTimeMillis()) }
}
