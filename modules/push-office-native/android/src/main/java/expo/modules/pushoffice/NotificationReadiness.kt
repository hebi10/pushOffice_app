package expo.modules.pushoffice

/** Pure conjunction shared by the Android readiness adapter and its regression tests. */
object NotificationReadiness {
  enum class Action { NONE, APP_DISABLED, REQUEST, SETTINGS }

  fun afterSave(wantsReminder: Boolean, pushEnabled: Boolean, allowed: Boolean, mayRequest: Boolean): Action = when {
    !wantsReminder -> Action.NONE
    !pushEnabled -> Action.APP_DISABLED
    allowed -> Action.NONE
    mayRequest -> Action.REQUEST
    else -> Action.SETTINGS
  }

  fun allowed(appEnabled: Boolean, runtimePermission: Boolean, channelEnabled: Boolean, groupEnabled: Boolean) =
    appEnabled && runtimePermission && channelEnabled && groupEnabled
}
