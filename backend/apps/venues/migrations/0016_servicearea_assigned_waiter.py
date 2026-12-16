import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0001_initial"),
        ("venues", "0015_diningtable_assigned_waiter"),
    ]

    operations = [
        migrations.AddField(
            model_name="servicearea",
            name="assigned_waiter",
            field=models.ForeignKey(
                blank=True,
                help_text="Optional dedicated waiter/captain for this counter or parcel area",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="assigned_service_areas",
                to="accounts.membership",
            ),
        ),
    ]
