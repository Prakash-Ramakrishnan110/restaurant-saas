from __future__ import annotations

import calendar
from datetime import date as date_cls
from typing import Any

from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Membership, StaffAdvance, StaffAttendance, StaffPayrollRecord
from apps.orders.models import DailyExpense, DailyExpenseCategory, PaymentMethod
from apps.rbac.constants import Permission
from apps.rbac.permissions import HasTenantPermission
from apps.tenants.models import Branch


def _resolve_staff_branch(tenant: Any, membership: Membership) -> Branch | None:
    return membership.branches.first() or Branch.objects.filter(tenant=tenant).first()


def _staff_display_name(m: Membership) -> str:
    return (m.user.full_name or "").strip() or (m.user.email or "").split("@")[0] or "Staff"


def _compute_earned_pay(
    membership: Membership,
    present: int,
    half_days: int,
    absent_days: int,
    days_in_month: int,
) -> int:
    salary = int(membership.monthly_salary_paise or 0)
    if salary <= 0:
        return 0
    effective_days = present + (0.5 * half_days)
    wtype = str(membership.wage_type or "MONTHLY").upper()
    if wtype == "DAILY":
        return int(round(effective_days * salary))
    if wtype == "WEEKLY":
        if present + half_days + absent_days == 0:
            return salary
        return int(round(effective_days * (salary / 7.0)))
    # Monthly salary: if attendance has been marked, deduct absent/half-day absences cleanly
    if present + half_days + absent_days == 0:
        return salary
    deductible_days = absent_days + (0.5 * half_days)
    if deductible_days <= 0:
        return salary
    per_day = salary / max(1, days_in_month)
    return max(0, int(round(salary - (deductible_days * per_day))))


class StaffAttendanceView(APIView):
    """Daily staff attendance list and marking endpoint."""

    def get_permissions(self) -> list[Any]:
        if self.request.method == "GET":
            return [IsAuthenticated(), HasTenantPermission(Permission.STAFF_VIEW)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.STAFF_MANAGE)()]

    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_date = str(request.query_params.get("date") or "").strip()
        try:
            target_date = date_cls.fromisoformat(raw_date) if raw_date else timezone.now().date()
        except ValueError:
            return Response(
                {"error": {"code": "INVALID_DATE", "message": "Date must be YYYY-MM-DD."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        members = list(
            Membership.objects.filter(tenant=tenant, is_active=True)
            .select_related("user")
            .order_by("user__full_name", "user__email")
        )
        records = {
            str(r.membership_id): r
            for r in StaffAttendance.objects.filter(tenant=tenant, date=target_date)
        }

        rows: list[dict[str, Any]] = []
        summary = {"present": 0, "half_day": 0, "absent": 0, "leave": 0, "unmarked": 0}
        for m in members:
            rec = records.get(str(m.id))
            st = rec.status if rec else None
            if st == StaffAttendance.AttendanceStatus.PRESENT:
                summary["present"] += 1
            elif st == StaffAttendance.AttendanceStatus.HALF_DAY:
                summary["half_day"] += 1
            elif st == StaffAttendance.AttendanceStatus.ABSENT:
                summary["absent"] += 1
            elif st == StaffAttendance.AttendanceStatus.LEAVE:
                summary["leave"] += 1
            else:
                summary["unmarked"] += 1

            rows.append(
                {
                    "membership_id": str(m.id),
                    "name": _staff_display_name(m),
                    "role": m.role,
                    "status": st,
                    "notes": rec.notes if rec else "",
                }
            )

        return Response(
            {
                "date": target_date.isoformat(),
                "summary": summary,
                "staff": rows,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_date = str(request.data.get("date") or "").strip()
        try:
            target_date = date_cls.fromisoformat(raw_date) if raw_date else timezone.now().date()
        except ValueError:
            return Response(
                {"error": {"code": "INVALID_DATE", "message": "Date must be YYYY-MM-DD."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        actor_membership = Membership.objects.filter(
            tenant=tenant, user_id=request.user.pk, is_active=True
        ).first()

        entries = request.data.get("entries")
        if not isinstance(entries, list):
            entries = [
                {
                    "membership_id": request.data.get("membership_id"),
                    "status": request.data.get("status"),
                    "notes": request.data.get("notes", ""),
                }
            ]

        valid_statuses = {c[0] for c in StaffAttendance.AttendanceStatus.choices}
        updated = 0
        for entry in entries:
            mid = entry.get("membership_id")
            att_status = str(entry.get("status") or "").upper()
            if not mid or att_status not in valid_statuses:
                continue
            member = Membership.objects.filter(tenant=tenant, id=mid, is_active=True).first()
            if not member:
                continue
            StaffAttendance.objects.update_or_create(
                membership=member,
                date=target_date,
                defaults={
                    "tenant": tenant,
                    "status": att_status,
                    "notes": str(entry.get("notes") or "")[:200],
                    "marked_by": actor_membership,
                },
            )
            updated += 1

        return Response(
            {"date": target_date.isoformat(), "updated": updated},
            status=status.HTTP_200_OK,
        )


class StaffAttendanceHistoryView(APIView):
    """Monthly day-by-day attendance register for all active staff."""

    def get_permissions(self) -> list[Any]:
        return [IsAuthenticated(), HasTenantPermission(Permission.STAFF_VIEW)()]

    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_month = str(request.query_params.get("month") or "").strip()
        try:
            if raw_month and len(raw_month) == 7 and raw_month[4] == "-":
                year, month_num = int(raw_month[:4]), int(raw_month[5:7])
            else:
                now = timezone.now().date()
                year, month_num = now.year, now.month
            days_in_month = calendar.monthrange(year, month_num)[1]
        except ValueError:
            return Response(
                {"error": {"code": "INVALID_MONTH", "message": "Month must be YYYY-MM."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        month_str = f"{year:04d}-{month_num:02d}"
        members = list(
            Membership.objects.filter(tenant=tenant, is_active=True)
            .select_related("user")
            .order_by("user__full_name", "user__email")
        )
        records = StaffAttendance.objects.filter(
            tenant=tenant, date__year=year, date__month=month_num
        )
        by_member: dict[str, dict[int, str]] = {}
        for r in records:
            by_member.setdefault(str(r.membership_id), {})[r.date.day] = r.status

        staff_rows = []
        for m in members:
            mid = str(m.id)
            day_map = by_member.get(mid, {})
            present = sum(1 for v in day_map.values() if v == "PRESENT")
            half = sum(1 for v in day_map.values() if v == "HALF_DAY")
            absent = sum(1 for v in day_map.values() if v == "ABSENT")
            leave = sum(1 for v in day_map.values() if v == "LEAVE")
            staff_rows.append(
                {
                    "membership_id": mid,
                    "name": _staff_display_name(m),
                    "role": m.role,
                    "days": {str(d): s for d, s in day_map.items()},
                    "present": present,
                    "half_day": half,
                    "absent": absent,
                    "leave": leave,
                }
            )

        return Response(
            {
                "month": month_str,
                "days_in_month": days_in_month,
                "staff": staff_rows,
            },
            status=status.HTTP_200_OK,
        )


class StaffPayrollView(APIView):
    """Monthly staff payroll calculation and settlement endpoint."""

    def get_permissions(self) -> list[Any]:
        if self.request.method == "GET":
            return [IsAuthenticated(), HasTenantPermission(Permission.STAFF_VIEW)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.STAFF_MANAGE)()]

    def _parse_month(self, raw_month: str) -> tuple[int, int, str]:
        if raw_month and len(raw_month) == 7 and raw_month[4] == "-":
            yr, mo = int(raw_month[:4]), int(raw_month[5:7])
            if 1 <= mo <= 12:
                return yr, mo, f"{yr:04d}-{mo:02d}"
        now = timezone.now().date()
        return now.year, now.month, f"{now.year:04d}-{now.month:02d}"

    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            year, month_num, month_str = self._parse_month(
                str(request.query_params.get("month") or "").strip()
            )
        except ValueError:
            return Response(
                {"error": {"code": "INVALID_MONTH", "message": "Month must be YYYY-MM."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        days_in_month = calendar.monthrange(year, month_num)[1]
        members = list(
            Membership.objects.filter(tenant=tenant, is_active=True)
            .select_related("user")
            .order_by("user__full_name", "user__email")
        )
        attendance_qs = StaffAttendance.objects.filter(
            tenant=tenant, date__year=year, date__month=month_num
        )
        counts_by_member: dict[str, dict[str, int]] = {}
        for rec in attendance_qs:
            mid = str(rec.membership_id)
            bucket = counts_by_member.setdefault(
                mid, {"present": 0, "half_day": 0, "absent": 0, "leave": 0}
            )
            if rec.status == StaffAttendance.AttendanceStatus.PRESENT:
                bucket["present"] += 1
            elif rec.status == StaffAttendance.AttendanceStatus.HALF_DAY:
                bucket["half_day"] += 1
            elif rec.status == StaffAttendance.AttendanceStatus.ABSENT:
                bucket["absent"] += 1
            elif rec.status == StaffAttendance.AttendanceStatus.LEAVE:
                bucket["leave"] += 1

        saved_records = {
            str(r.membership_id): r
            for r in StaffPayrollRecord.objects.filter(tenant=tenant, month=month_str)
        }
        advances_qs = StaffAdvance.objects.filter(
            tenant=tenant, date__year=year, date__month=month_num
        ).order_by("-date", "-created_at")
        advances_by_member: dict[str, list[dict[str, Any]]] = {}
        for adv in advances_qs:
            advances_by_member.setdefault(str(adv.membership_id), []).append(
                {
                    "id": str(adv.id),
                    "date": adv.date.isoformat(),
                    "amount_paise": int(adv.amount_paise),
                    "note": adv.note,
                }
            )

        payroll_rows: list[dict[str, Any]] = []
        total_net_paise = 0
        for m in members:
            mid = str(m.id)
            c = counts_by_member.get(mid, {"present": 0, "half_day": 0, "absent": 0, "leave": 0})
            saved = saved_records.get(mid)
            adv_list = advances_by_member.get(mid, [])
            logged_advance_paise = sum(a["amount_paise"] for a in adv_list)
            base_pay = _compute_earned_pay(
                m, c["present"], c["half_day"], c["absent"], days_in_month
            )
            advance = (
                logged_advance_paise
                if logged_advance_paise > 0
                else (int(saved.advance_deduction_paise) if saved else 0)
            )
            overtime = int(saved.overtime_paise) if saved else 0
            bonus = int(saved.bonus_paise) if saved else 0
            payment_method = (saved.payment_method if saved else "CASH") or "CASH"
            net_pay = (
                int(saved.net_pay_paise)
                if (saved and saved.is_paid)
                else max(0, base_pay + overtime + bonus - advance)
            )
            total_net_paise += net_pay

            payroll_rows.append(
                {
                    "membership_id": mid,
                    "name": _staff_display_name(m),
                    "role": m.role,
                    "wage_type": m.wage_type or "MONTHLY",
                    "monthly_salary_paise": int(m.monthly_salary_paise or 0),
                    "days_present": c["present"],
                    "half_days": c["half_day"],
                    "absent_days": c["absent"],
                    "leave_days": c["leave"],
                    "base_pay_paise": base_pay,
                    "advance_deduction_paise": advance,
                    "advances": adv_list,
                    "overtime_paise": overtime,
                    "bonus_paise": bonus,
                    "net_pay_paise": net_pay,
                    "is_paid": saved.is_paid if saved else False,
                    "payment_method": payment_method,
                    "paid_at": saved.paid_at.isoformat() if (saved and saved.paid_at) else None,
                    "notes": saved.notes if saved else "",
                }
            )

        return Response(
            {
                "month": month_str,
                "days_in_month": days_in_month,
                "total_net_paise": total_net_paise,
                "payroll": payroll_rows,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        mid = str(request.data.get("membership_id") or "").strip()
        member = (
            Membership.objects.filter(tenant=tenant, id=mid, is_active=True).first()
            if mid
            else None
        )
        if not member:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Staff member not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )

        try:
            year, month_num, month_str = self._parse_month(
                str(request.data.get("month") or "").strip()
            )
        except ValueError:
            return Response(
                {"error": {"code": "INVALID_MONTH", "message": "Month must be YYYY-MM."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Update salary configuration if provided
        update_fields: list[str] = []
        if (
            "monthly_salary_paise" in request.data
            and request.data["monthly_salary_paise"] is not None
        ):
            member.monthly_salary_paise = max(0, int(request.data["monthly_salary_paise"]))
            update_fields.append("monthly_salary_paise")
        if "wage_type" in request.data and str(request.data["wage_type"]).upper() in (
            "MONTHLY",
            "WEEKLY",
            "DAILY",
        ):
            member.wage_type = str(request.data["wage_type"]).upper()
            update_fields.append("wage_type")
        if update_fields:
            member.save(update_fields=update_fields)

        days_in_month = calendar.monthrange(year, month_num)[1]
        att_qs = StaffAttendance.objects.filter(
            tenant=tenant, membership=member, date__year=year, date__month=month_num
        )
        present = att_qs.filter(status=StaffAttendance.AttendanceStatus.PRESENT).count()
        half_days = att_qs.filter(status=StaffAttendance.AttendanceStatus.HALF_DAY).count()
        absent_days = att_qs.filter(status=StaffAttendance.AttendanceStatus.ABSENT).count()

        base_pay = _compute_earned_pay(member, present, half_days, absent_days, days_in_month)
        existing = StaffPayrollRecord.objects.filter(membership=member, month=month_str).first()
        logged_advance_paise = sum(
            int(a.amount_paise)
            for a in StaffAdvance.objects.filter(
                tenant=tenant, membership=member, date__year=year, date__month=month_num
            )
        )
        advance = (
            logged_advance_paise
            if logged_advance_paise > 0
            else (
                max(0, int(request.data["advance_deduction_paise"]))
                if "advance_deduction_paise" in request.data
                and request.data["advance_deduction_paise"] is not None
                else (int(existing.advance_deduction_paise) if existing else 0)
            )
        )
        overtime = (
            max(0, int(request.data["overtime_paise"]))
            if "overtime_paise" in request.data and request.data["overtime_paise"] is not None
            else (int(existing.overtime_paise) if existing else 0)
        )
        bonus = (
            max(0, int(request.data["bonus_paise"]))
            if "bonus_paise" in request.data and request.data["bonus_paise"] is not None
            else (int(existing.bonus_paise) if existing else 0)
        )
        raw_pm = str(
            request.data.get("payment_method") or (existing.payment_method if existing else "CASH")
        ).upper()
        payment_method = raw_pm if raw_pm in ("CASH", "UPI", "BANK") else "CASH"
        net_pay = max(0, base_pay + overtime + bonus - advance)
        mark_paid = bool(request.data.get("mark_paid", existing.is_paid if existing else False))
        paid_at = timezone.now() if mark_paid else None

        # Auto-sync paid salary into DailyExpense for true Net Profit tracking
        salary_expense_id = existing.salary_expense_id if existing else None
        exp_pm = (
            PaymentMethod.UPI
            if payment_method == "UPI"
            else (PaymentMethod.CARD if payment_method == "BANK" else PaymentMethod.CASH)
        )
        if mark_paid and net_pay > 0:
            branch = _resolve_staff_branch(tenant, member)
            if branch:
                exp_title = f"Salary ({month_str}): {_staff_display_name(member)}"[:140]
                if salary_expense_id:
                    DailyExpense.objects.filter(tenant=tenant, id=salary_expense_id).update(
                        amount_paise=net_pay,
                        title=exp_title,
                        payment_method=exp_pm,
                        note=f"Auto-recorded from Payroll ({month_str}) via {payment_method}",
                    )
                else:
                    exp = DailyExpense.objects.create(
                        tenant=tenant,
                        branch=branch,
                        expense_date=timezone.now().date(),
                        category=DailyExpenseCategory.STAFF_ADVANCE,
                        title=exp_title,
                        amount_paise=net_pay,
                        payment_method=exp_pm,
                        note=f"Auto-recorded from Payroll ({month_str}) via {payment_method}",
                        recorded_by=request.user,
                    )
                    salary_expense_id = exp.id
        elif not mark_paid and salary_expense_id:
            DailyExpense.objects.filter(tenant=tenant, id=salary_expense_id).delete()
            salary_expense_id = None

        rec, _ = StaffPayrollRecord.objects.update_or_create(
            membership=member,
            month=month_str,
            defaults={
                "tenant": tenant,
                "days_present": present,
                "half_days": half_days,
                "absent_days": absent_days,
                "base_pay_paise": base_pay,
                "advance_deduction_paise": advance,
                "overtime_paise": overtime,
                "bonus_paise": bonus,
                "net_pay_paise": net_pay,
                "is_paid": mark_paid,
                "payment_method": payment_method,
                "paid_at": paid_at,
                "salary_expense_id": salary_expense_id,
                "notes": str(request.data.get("notes") or "")[:255],
            },
        )
        return Response(
            {
                "membership_id": str(member.id),
                "month": month_str,
                "net_pay_paise": rec.net_pay_paise,
                "is_paid": rec.is_paid,
            },
            status=status.HTTP_200_OK,
        )


class StaffAdvanceView(APIView):
    """Create or delete date-wise salary advances (auto-synced to DailyExpense)."""

    def get_permissions(self) -> list[Any]:
        if self.request.method == "GET":
            return [IsAuthenticated(), HasTenantPermission(Permission.STAFF_VIEW)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.STAFF_MANAGE)()]

    def post(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        mid = str(request.data.get("membership_id") or "").strip()
        member = (
            Membership.objects.filter(tenant=tenant, id=mid, is_active=True).first()
            if mid
            else None
        )
        if not member:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Staff member not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )

        amount_paise = max(0, int(request.data.get("amount_paise") or 0))
        if amount_paise <= 0:
            return Response(
                {"error": {"code": "INVALID_AMOUNT", "message": "Advance amount must be > 0."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_date = str(request.data.get("date") or "").strip()
        try:
            adv_date = date_cls.fromisoformat(raw_date) if raw_date else timezone.now().date()
        except ValueError:
            return Response(
                {"error": {"code": "INVALID_DATE", "message": "Date must be YYYY-MM-DD."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        note = str(request.data.get("note") or "").strip()[:200]
        actor_membership = Membership.objects.filter(
            tenant=tenant, user_id=request.user.pk, is_active=True
        ).first()

        expense_id = None
        branch = _resolve_staff_branch(tenant, member)
        if branch:
            exp = DailyExpense.objects.create(
                tenant=tenant,
                branch=branch,
                expense_date=adv_date,
                category=DailyExpenseCategory.STAFF_ADVANCE,
                title=f"Advance: {_staff_display_name(member)}"[:140],
                amount_paise=amount_paise,
                payment_method=PaymentMethod.CASH,
                note=note or "Staff salary advance",
                recorded_by=request.user,
            )
            expense_id = exp.id

        adv = StaffAdvance.objects.create(
            tenant=tenant,
            membership=member,
            date=adv_date,
            amount_paise=amount_paise,
            note=note,
            expense_id=expense_id,
            recorded_by=actor_membership,
        )
        return Response(
            {
                "id": str(adv.id),
                "date": adv.date.isoformat(),
                "amount_paise": adv.amount_paise,
                "note": adv.note,
            },
            status=status.HTTP_201_CREATED,
        )

    def delete(self, request: Request, pk: str | None = None) -> Response:
        tenant = getattr(request, "tenant", None)
        adv = StaffAdvance.objects.filter(tenant=tenant, id=pk).first() if pk else None
        if not adv:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Advance entry not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        if adv.expense_id:
            DailyExpense.objects.filter(tenant=tenant, id=adv.expense_id).delete()
        adv.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
