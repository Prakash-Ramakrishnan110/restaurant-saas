from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("orders", "0022_order_assigned_rider_order_cod_collected_paise_and_more"),
    ]

    operations = [
        migrations.RunSQL(
            sql='ALTER TABLE "orders_order" DROP COLUMN IF EXISTS "delivery_area";',
            reverse_sql=migrations.RunSQL.noop,
        ),
    ]
