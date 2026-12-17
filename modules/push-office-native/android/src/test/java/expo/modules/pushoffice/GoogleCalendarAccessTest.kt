package expo.modules.pushoffice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GoogleCalendarAccessTest {
  private val app = "/calendars/test%40group.calendar.google.com/events"
  private val primary = "/calendars/primary/events"
  private val event = "a".repeat(64)

  @Test fun aReadSessionCanOnlyListEvents() {
    val read = GoogleCalendarAccess.READ
    assertEquals("https://www.googleapis.com/auth/calendar.events.readonly", read.scope)
    assertTrue(read.allows("GET", "$primary?singleEvents=true"))
    assertTrue(read.allows("GET", "$app?singleEvents=true"))
    assertFalse(read.allows("POST", "/calendars?fields=id"))
    assertFalse(read.allows("POST", app))
    assertFalse(read.allows("PATCH", "$app/$event"))
  }

  @Test fun writingIsLimitedToCreationAndAppEventOperations() {
    val write = GoogleCalendarAccess.WRITE
    assertEquals("https://www.googleapis.com/auth/calendar.app.created", write.scope)
    assertTrue(write.allows("POST", "/calendars?fields=id"))
    assertTrue(write.allows("POST", "$app?fields=id,etag"))
    assertTrue(write.allows("GET", "$app/$event?fields=id"))
    assertTrue(write.allows("PATCH", "$app/$event?fields=id"))
    assertFalse(write.allows("GET", primary))
    assertFalse(write.allows("POST", primary))
    assertFalse(write.allows("PATCH", "$primary/$event"))
    assertFalse(write.allows("DELETE", "$app/$event"))
    assertFalse(write.allows("POST", "/calendars/abc/acl"))
  }
}
