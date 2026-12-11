from django.db import migrations


def demote_tenant_members_from_platform_admin(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    Membership = apps.get_model("accounts", "Membership")

    member_user_ids = list(
        Membership.objects.filter(is_active=True).values_list("user_id", flat=True).distinct()
    )
    if member_user_ids:
        User.objects.filter(id__in=member_user_ids, is_platform_admin=True).exclude(
            email__iexact="admin@fusionengine.in"
        ).update(is_platform_admin=False, is_staff=False, is_superuser=False)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0007_staffpayrollrecord_overtime_paise_and_more"),
    ]

    operations = [
        migrations.RunPython(
            demote_tenant_members_from_platform_admin,
            migrations.RunPython.noop,
        ),
    ]
