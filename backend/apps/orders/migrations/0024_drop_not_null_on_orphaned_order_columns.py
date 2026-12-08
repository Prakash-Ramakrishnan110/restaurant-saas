from typing import Any

from django.db import migrations


def relax_orphaned_order_columns(apps: Any, schema_editor: Any) -> None:
    """Drop NOT NULL constraints on any legacy/orphaned columns in orders_order."""
    if schema_editor.connection.vendor != "postgresql":
        return

    order_model = apps.get_model("orders", "Order")
    expected_columns = {field.column for field in order_model._meta.concrete_fields}

    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = 'orders_order'
              AND is_nullable = 'NO'
            """
        )
        not_null_columns = [row[0] for row in cursor.fetchall()]

        for col in not_null_columns:
            if col not in expected_columns:
                quoted = schema_editor.quote_name(col)
                cursor.execute(f'ALTER TABLE "orders_order" ALTER COLUMN {quoted} DROP NOT NULL;')


class Migration(migrations.Migration):
    dependencies = [
        ("orders", "0023_drop_legacy_delivery_area"),
    ]

    operations = [
        migrations.RunPython(relax_orphaned_order_columns, migrations.RunPython.noop),
    ]
