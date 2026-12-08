from __future__ import annotations

from celery import shared_task

from apps.messaging.services import (
    process_inbound_message,
    run_pii_retention_cleanup,
    send_pending_approval_reminders,
)


@shared_task(
    name="apps.messaging.tasks.process_inbound_message_task",
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=3,
)
def process_inbound_message_task(
    *,
    wa_message_id: str,
    from_phone: str,
    msg_type: str,
    text_body: str = "",
) -> dict:
    return process_inbound_message(
        wa_message_id=wa_message_id,
        from_phone=from_phone,
        msg_type=msg_type,
        text_body=text_body,
    )


@shared_task(name="apps.messaging.tasks.run_pii_retention_task")
def run_pii_retention_task() -> int:
    return run_pii_retention_cleanup()


@shared_task(name="apps.messaging.tasks.send_pending_approval_reminders_task")
def send_pending_approval_reminders_task() -> int:
    return send_pending_approval_reminders()
