import logging

from celery import shared_task

logger = logging.getLogger(__name__)


@shared_task(name="apps.core.tasks.health_check_task")
def health_check_task() -> str:
    """Celery health-check task to verify broker and worker connectivity."""
    logger.info("Executing Celery health check task")
    return "celery_ok"


@shared_task(name="apps.core.tasks.expire_idle_sessions_task")
def expire_idle_sessions_task(timeout_minutes: int = 180) -> int:
    """Scheduled task to close abandoned table sessions with no activity after timeout threshold."""
    from apps.venues.services import expire_idle_sessions

    logger.info(f"Checking for idle table sessions exceeding {timeout_minutes}m timeout")
    closed_count = expire_idle_sessions(timeout_minutes=timeout_minutes)
    logger.info(f"Closed {closed_count} idle table sessions")
    return closed_count


@shared_task(name="apps.core.tasks.send_scheduled_daily_closing_reports_task")
def send_scheduled_daily_closing_reports_task() -> int:
    """Send scheduled WhatsApp daily closing reports for branches whose local time has passed."""
    import zoneinfo
    from django.utils import timezone
    from apps.tenants.models import Branch
    from apps.orders.whatsapp_service import (
        is_whatsapp_configured,
        send_branch_daily_closing_report,
    )

    if not is_whatsapp_configured():
        return 0

    now_utc = timezone.now()
    branches = (
        Branch.unscoped.filter(
            is_active=True,
            tenant__status="ACTIVE",
            owner_report_mode__in=[
                Branch.DailyReportMode.SCHEDULED,
                Branch.DailyReportMode.BOTH,
            ],
            owner_report_schedule_time__isnull=False,
        )
        .select_related("tenant")
        .iterator()
    )

    sent_total = 0
    for branch in branches:
        tz_name = getattr(branch.tenant, "timezone", None) or "Asia/Kolkata"
        try:
            tz = zoneinfo.ZoneInfo(tz_name)
        except Exception:
            tz = zoneinfo.ZoneInfo("Asia/Kolkata")
        local_now = now_utc.astimezone(tz)
        local_today = local_now.date()

        if branch.owner_report_last_sent_date == local_today:
            continue
        if local_now.time() < branch.owner_report_schedule_time:
            continue

        try:
            res = send_branch_daily_closing_report(branch)
            if res.get("sent"):
                sent_total += 1
        except Exception as exc:
            logger.warning("Scheduled daily report failed for branch %s: %s", branch.id, exc)

    return sent_total
