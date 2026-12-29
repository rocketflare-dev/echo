package dev.rocketflare.push

/** Where a message was said and by whom, from the title and the address it was sent with (`pushPayload` in the server). */
class Place(val conversation: String?, val sender: String, val channel: String?) {
  companion object {
    /** Written as a path, or encoded inside another address. */
    private val CONVERSATION = Regex("channels(?:/|%2F)([0-9a-f-]{36})", RegexOption.IGNORE_CASE)
    private const val IN = " in #"

    fun of(title: String, url: String): Place {
      val conversation = CONVERSATION.find(url)?.groupValues?.get(1)
      // A channel's name has no space in it, so the last is the one between them.
      val at = title.lastIndexOf(IN)
      if (at <= 0) return Place(conversation, title.ifBlank { "Someone" }, null)
      return Place(conversation, title.substring(0, at), "#" + title.substring(at + IN.length))
    }

    fun count(messages: Int) = when {
      messages <= 1 -> "New message"
      messages >= MOST -> "$MOST+ new messages"
      else -> "$messages new messages"
    }

    /** As many as Android keeps of one conversation. */
    const val MOST = 25
  }
}
