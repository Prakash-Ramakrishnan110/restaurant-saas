import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0001_initial"),
        ("venues", "0014_tablereservation"),
    ]

    operations = [
        migrations.AddField(
            model_name="diningtable",
            name="assigned_waiter",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="assigned_tables",
                to="accounts.membership",
            ),
        ),
    ]
