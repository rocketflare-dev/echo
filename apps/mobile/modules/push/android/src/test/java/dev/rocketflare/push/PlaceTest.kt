package dev.rocketflare.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlaceTest {
  private val id = "675d2b9f-a0c7-4958-b833-0edb6fbf26dd"
  private val url = "/open/5e0de300-0000-4000-8000-000000000001?to=%2Fchannels%2F$id%3Fmessage%3D4"

  @Test fun aChannel() {
    val place = Place.of("Sam in #lunch in #general", url)
    assertEquals(id, place.conversation)
    assertEquals("Sam in #lunch", place.sender)
    assertEquals("#general", place.channel)
  }

  @Test fun aDirectMessage() {
    val place = Place.of("Sam", url)
    assertEquals("Sam", place.sender)
    assertNull(place.channel)
  }

  @Test fun theTestIsOfNoConversation() =
    assertNull(Place.of("Echo", "/open/x?to=%2Fnotification-settings").conversation)

  @Test fun counts() {
    assertEquals("New message", Place.count(1))
    assertEquals("7 new messages", Place.count(7))
    assertEquals("25+ new messages", Place.count(25))
  }
}
