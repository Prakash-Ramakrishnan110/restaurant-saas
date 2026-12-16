from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("tenants", "0014_businesssettings_delivery_enabled_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="branch",
            name="upi_enabled",
            field=models.BooleanField(default=True),
        ),
    ]
