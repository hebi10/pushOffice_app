package expo.modules.pushoffice

import org.junit.Assert.assertEquals
import org.junit.Test

class ReminderPermissionTest {
  @Test fun savedScheduleAndNotificationDeliveryAreSeparate() {
    assertEquals(NotificationReadiness.Action.NONE, NotificationReadiness.afterSave(false,true,false,true))
    assertEquals(NotificationReadiness.Action.APP_DISABLED, NotificationReadiness.afterSave(true,false,false,true))
    assertEquals(NotificationReadiness.Action.REQUEST, NotificationReadiness.afterSave(true,true,false,true))
    assertEquals(NotificationReadiness.Action.SETTINGS, NotificationReadiness.afterSave(true,true,false,false))
    assertEquals(NotificationReadiness.Action.NONE, NotificationReadiness.afterSave(true,true,true,false))
  }
}
