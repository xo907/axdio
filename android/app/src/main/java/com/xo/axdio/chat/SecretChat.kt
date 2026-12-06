package com.xo.axdio.chat

/** Secret chats live on one device on each side (web: Chat.secretState in web/app/social.js). Pure, so it can be tested. */
object SecretChat {
    /**
     * Where a secret chat stands for [me] on this phone. [myDevice] is this phone's device id (null while locked),
     * [devs] the device each side opened it on, [name] the other person's name, and [trusted] whether a device's
     * card is vouched for by that person's pinned account key (null when this phone can't check: locked).
     */
    fun state(me: String, members: List<String>, myDevice: String?, devs: Map<String, Map<String, Any?>?>, name: String,
              trusted: ((String, Map<String, Any?>?) -> Boolean)?): ConvState {
        val other = members.firstOrNull { it != me }.orEmpty()
        val here = myDevice != null && devs[me]?.get("id") == myDevice
        val invite = devs[me] == null
        val elsewhere = devs[me] != null && !here
        val waiting = devs[other] == null
        val base = ConvState(members, true, "", here = here, invite = invite, elsewhere = elsewhere, waiting = waiting)
        if (trusted != null && devs.any { (u, dv) -> !trusted(u, dv) })
            return base.copy(ok = false, problem = "This secret chat's device keys can't be verified, so it isn't safe to use.")
        return when {
            invite -> base.copy(ok = false, quiet = true, problem = "$name started a secret chat. Open it to read and reply on this phone.")
            elsewhere -> base.copy(ok = false, problem = "This secret chat is open on another of your devices.")
            waiting -> base.copy(ok = false, quiet = here, problem = "Waiting for $name to open this secret chat on their device.")
            else -> base
        }
    }
}
