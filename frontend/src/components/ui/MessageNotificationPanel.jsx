import Avatar from
  "../profile/Avatar.jsx";

import Icon from
  "./Icon.jsx";


function notificationTime(
  value,
) {
  if (!value) {
    return "";
  }

  const date =
    new Date(
      value,
    );

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return "";
  }

  return date.toLocaleTimeString(
    [],
    {
      hour:
        "numeric",
      minute:
        "2-digit",
    },
  );
}


export default function MessageNotificationPanel({
  data,
  isAdmin = false,
  onOpenNotification,
  onDeleteNotification,
  onNavigate,
  playlistUpdate,
  onDownloadPlaylistUpdate,
  onDismissPlaylistUpdate,
  milestoneNotification,
  onDismissMilestoneNotification,
  onEnablePush,
  pushBusy = false,
  pushEnabled = false,
}) {
  const allNotifications =
    Array.isArray(data?.notifications)
      ? data.notifications
      : [];
  const notifications = allNotifications.filter((notification) => {
    if (notification?.type !== "admin_activity" && notification?.type !== "admin_account_notification") return true;
    const kind = String(notification?.kind ?? notification?.notification_kind ?? "").replace(/[-_]/g, "").toLowerCase();
    const content = `${notification?.title ?? ""} ${notification?.body ?? ""}`.toLowerCase();
    return !/(heartbeat|healthcheck|monitor(?:ing)?|servicecheck|systemcheck|automated|automation|scheduled|background(?:job|task)|workerstatus|polling|maintenance|cleanup|backfill|syncjob|cachewarm)/i.test(`${kind} ${content}`);
  });

  const filteredOutCount = allNotifications.length - notifications.length;
  const unreadCount = Math.max(0, (Number(data?.unread_count ?? 0) || 0) - filteredOutCount);

  return (
    <div className="message-notification-block">
      <div className="message-notification-block__heading">
        <span>
          NOTIFICATIONS
        </span>

        <strong>
          {unreadCount + (playlistUpdate ? 1 : 0) + (milestoneNotification ? 1 : 0)}
        </strong>
      </div>

      {playlistUpdate || milestoneNotification ? (
        <div className="message-notification-list message-notification-list--local">
          {milestoneNotification ? (
            <article className="message-notification-row message-notification-row--milestone">
              <div className="message-notification-row__open">
                <span className="message-notification-local-icon"><Icon name="music" size={17} /></span>
                <span>
                  <strong>{milestoneNotification.title}</strong>
                  <em>{milestoneNotification.body}</em>
                  <small>Listening milestone</small>
                </span>
                <small>{notificationTime(milestoneNotification.created_at)}</small>
              </div>
              <button className="message-notification-row__delete" type="button" aria-label="Dismiss listening milestone" onClick={onDismissMilestoneNotification}>
                <Icon name="close" size={13} />
              </button>
            </article>
          ) : null}
          {playlistUpdate ? (
            <article className="message-notification-row message-notification-row--download-update">
              <div className="message-notification-row__open">
                <span className="message-notification-local-icon"><Icon name="download" size={17} /></span>
                <span>
                  <strong>{(playlistUpdate.missingTracks || []).length} new {(playlistUpdate.missingTracks || []).length === 1 ? "song" : "songs"}</strong>
                  <em>Available in {playlistUpdate.playlist?.title || "your playlist"}</em>
                  {playlistUpdate.status === "downloading" ? <small>Downloading · {Math.round(Number(playlistUpdate.progress || 0) * 100)}%</small> : <small>Ready to download</small>}
                </span>
              </div>
              <div className="message-notification-local-actions">
                <button type="button" disabled={playlistUpdate.status === "downloading"} onClick={onDownloadPlaylistUpdate}>
                  {playlistUpdate.status === "downloading" ? "Downloading" : "Download"}
                </button>
                <button type="button" aria-label="Dismiss playlist update" disabled={playlistUpdate.status === "downloading"} onClick={onDismissPlaylistUpdate}>
                  <Icon name="close" size={13} />
                </button>
              </div>
            </article>
          ) : null}
        </div>
      ) : null}

      {notifications.length > 0 || playlistUpdate || milestoneNotification ? (
        <div className="message-notification-list">
          {notifications.map(
            (
              notification,
            ) => {
              const adminActivity =
                notification.type ===
                  "admin_activity" ||
                notification.type ===
                  "admin_account_notification";

              return (
                <div
                  className="message-notification-row"
                  key={
                    adminActivity
                      ? notification
                          .notification_id
                      : notification
                          .message_id
                  }
                >
                  <button
                    className="message-notification-row__open"
                    type="button"
                    onClick={() => {
                      onOpenNotification?.(
                        notification,
                      );
                    }}
                  >
                    <Avatar
                      src={
                        adminActivity
                          ? null
                          : notification
                              .sender_avatar_url
                      }
                      name={
                        adminActivity
                          ? (
                              notification
                                .actor_username
                              || "HyperSynced"
                            )
                          : notification
                              .sender_display_name
                      }
                      size="small"
                    />

                    <span>
                      <strong>
                        {adminActivity
                          ? notification.title
                          : notification
                              .sender_display_name}
                      </strong>

                      <em>
                        {adminActivity
                          ? notification.body
                          : notification.preview}
                      </em>
                    </span>

                    <small>
                      {notificationTime(
                        notification
                          .created_at,
                      )}
                    </small>
                  </button>

                  <button
                    className="message-notification-row__delete"
                    type="button"
                    aria-label="Dismiss notification"
                    title="Dismiss notification"
                    onClick={() => {
                      onDeleteNotification?.(
                        notification,
                      );
                    }}
                  >
                    <Icon
                      name="close"
                      size={13}
                    />
                  </button>
                </div>
              );
            },
          )}
        </div>
      ) : (
        <div className="message-notification-empty">
          <Icon
            name="mail"
            size={18}
          />

          <span>
            No unread notifications
          </span>
        </div>
      )}

      {isAdmin && onNavigate ? (
        <button
          type="button"
          className="message-push-enable"
          onClick={() => {
            onNavigate("admin");
            window.setTimeout(() => {
              document.getElementById("admin-ai-questions")?.scrollIntoView({ behavior: "smooth", block: "center" });
            }, 250);
          }}
        >
          <Icon name="brain" size={14} />
          Open AI Questions
          <Icon name="chevron-right" size={13} />
        </button>
      ) : null}

      {onEnablePush ? (
        <>
          <button
            type="button"
            className={
              pushEnabled
                ? "message-push-enable is-enabled"
                : "message-push-enable"
            }
            disabled={
              pushBusy ||
              pushEnabled
            }
            onClick={
              onEnablePush
            }
          >
            <Icon
              name="bell"
              size={14}
            />

            {pushEnabled
              ? "Push notifications on"
              : pushBusy
                ? "Turning on..."
                : "Enable push notifications"}
          </button>

        </>
      ) : null}
    </div>
  );
}
