import django.db.models.deletion
from django.db import migrations, models


def backfill_inventory_item_branch(apps, schema_editor):
    Branch = apps.get_model("tenants", "Branch")
    InventoryItem = apps.get_model("inventory", "InventoryItem")

    tenant_ids = set(
        InventoryItem.objects.filter(branch__isnull=True).values_list("tenant_id", flat=True)
    )
    for tid in tenant_ids:
        first_branch_id = (
            Branch.objects.filter(tenant_id=tid)
            .order_by("created_at")
            .values_list("id", flat=True)
            .first()
        )
        if first_branch_id:
            InventoryItem.objects.filter(tenant_id=tid, branch__isnull=True).update(
                branch_id=first_branch_id
            )


class Migration(migrations.Migration):

    dependencies = [
        ("inventory", "0002_goodsreceipt_goodsreceiptline_inventoryitem_and_more"),
        ("tenants", "0014_businesssettings_delivery_enabled_and_more"),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name="inventoryitem",
            name="unique_tenant_inventory_item_name",
        ),
        migrations.AddField(
            model_name="inventoryitem",
            name="branch",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="inventory_items",
                to="tenants.branch",
            ),
        ),
        migrations.AddConstraint(
            model_name="inventoryitem",
            constraint=models.UniqueConstraint(
                condition=models.Q(("branch__isnull", True)),
                fields=("tenant", "name"),
                name="unique_tenant_inventory_item_name_shared",
            ),
        ),
        migrations.AddConstraint(
            model_name="inventoryitem",
            constraint=models.UniqueConstraint(
                condition=models.Q(("branch__isnull", False)),
                fields=("tenant", "branch", "name"),
                name="unique_tenant_branch_inventory_item_name",
            ),
        ),
        migrations.RunPython(backfill_inventory_item_branch, migrations.RunPython.noop),
    ]
