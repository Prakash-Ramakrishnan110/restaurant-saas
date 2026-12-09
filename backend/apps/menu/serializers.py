from rest_framework import serializers

from apps.menu.models import (
    BranchItemAvailability,
    ComboItem,
    FoodCatalogItem,
    ItemImage,
    ItemVariant,
    MenuCategory,
    MenuItem,
    MenuTranslation,
    Option,
    OptionGroup,
    UnassignedPhoto,
)


class MenuCategorySerializer(serializers.ModelSerializer):
    items_count = serializers.SerializerMethodField()

    class Meta:
        model = MenuCategory
        fields = [
            "id",
            "branch_id",
            "name",
            "name_ta",
            "meal_time",
            "offer_enabled",
            "offer_label",
            "offer_discount_percent",
            "offer_valid_from",
            "offer_valid_until",
            "sort_order",
            "is_active",
            "items_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "branch_id", "created_at", "updated_at", "items_count"]

    def get_items_count(self, obj: MenuCategory) -> int:
        return obj.items.count()


class ItemVariantSerializer(serializers.ModelSerializer):
    class Meta:
        model = ItemVariant
        fields = [
            "id",
            "branch_id",
            "name",
            "name_ta",
            "price_paise",
            "is_default",
            "sort_order",
        ]
        read_only_fields = ["id"]


class OptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Option
        fields = [
            "id",
            "branch_id",
            "name",
            "name_ta",
            "price_delta_paise",
            "is_default",
            "is_active",
            "sort_order",
        ]
        read_only_fields = ["id"]


class OptionGroupSerializer(serializers.ModelSerializer):
    options = OptionSerializer(many=True, required=False)

    class Meta:
        model = OptionGroup
        fields = [
            "id",
            "branch_id",
            "name",
            "name_ta",
            "min_select",
            "max_select",
            "sort_order",
            "is_active",
            "options",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def create(self, validated_data):
        options_data = validated_data.pop("options", [])
        group = super().create(validated_data)
        for opt_data in options_data:
            Option.objects.create(group=group, **opt_data)
        return group

    def update(self, instance, validated_data):
        options_data = validated_data.pop("options", None)
        instance = super().update(instance, validated_data)
        if options_data is not None:
            # Replace or update options
            instance.options.all().delete()
            for opt_data in options_data:
                Option.objects.create(group=instance, **opt_data)
        return instance


class ItemImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ItemImage
        fields = [
            "id",
            "position",
            "is_primary",
            "image_original",
            "image_card",
            "image_thumb",
            "image_bytes",
            "focus_x",
            "focus_y",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]


class UnassignedPhotoSerializer(serializers.ModelSerializer):
    proposed_item_name = serializers.CharField(
        source="proposed_item.name", read_only=True, default=""
    )

    class Meta:
        model = UnassignedPhoto
        fields = [
            "id",
            "original_filename",
            "image_original",
            "image_card",
            "image_thumb",
            "image_bytes",
            "proposed_item",
            "proposed_item_name",
            "match_score",
            "match_tier",
            "expires_at",
            "created_at",
        ]
        read_only_fields = fields


class MenuTranslationSerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuTranslation
        fields = [
            "id",
            "entity_type",
            "entity_id",
            "language",
            "field",
            "text",
            "status",
            "source",
            "reviewed_at",
            "updated_at",
        ]
        read_only_fields = ["id", "reviewed_at", "updated_at"]


class ComboItemInputSerializer(serializers.Serializer):
    item_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1, default=1)


class MenuItemSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    variants = ItemVariantSerializer(many=True, read_only=True)
    gallery = ItemImageSerializer(source="gallery_images", many=True, read_only=True)
    option_groups = serializers.SerializerMethodField()
    is_available = serializers.SerializerMethodField()
    combo_items = serializers.SerializerMethodField()
    combo_components = ComboItemInputSerializer(many=True, required=False, write_only=True)

    class Meta:
        model = MenuItem
        fields = [
            "id",
            "branch_id",
            "category",
            "category_name",
            "name",
            "name_ta",
            "description",
            "description_ta",
            "ingredients_note",
            "allergen_note",
            "base_price_paise",
            "food_type",
            "prep_minutes",
            "is_bestseller",
            "is_festival_offer",
            "festival_offer_label",
            "festival_offer_price_paise",
            "festival_offer_discount_percent",
            "festival_offer_valid_from",
            "festival_offer_valid_until",
            "is_combo",
            "combo_compare_price_paise",
            "combo_valid_days",
            "combo_valid_until",
            "combo_items",
            "combo_components",
            "is_active",
            "sort_order",
            "image_original",
            "image_card",
            "image_thumb",
            "image_bytes",
            "image_focus_x",
            "image_focus_y",
            "gallery",
            "variants",
            "option_groups",
            "is_available",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "branch_id",
            "image_original",
            "image_card",
            "image_thumb",
            "image_bytes",
            "gallery",
            "created_at",
            "updated_at",
            "category_name",
            "variants",
            "option_groups",
            "combo_items",
            "is_available",
        ]

    def _sync_combo_components(self, combo_item: MenuItem, components: list[dict] | None) -> None:
        if components is None:
            return
        seen_ids = set()
        valid_rows: list[tuple[MenuItem, int]] = []
        for entry in components:
            comp_id = entry["item_id"]
            if comp_id == combo_item.id or comp_id in seen_ids:
                continue
            target = MenuItem.objects.filter(tenant=combo_item.tenant, id=comp_id).first()
            if not target:
                raise serializers.ValidationError(
                    {"combo_components": f"Menu item {comp_id} not found for this restaurant."}
                )
            seen_ids.add(comp_id)
            valid_rows.append((target, max(1, int(entry.get("quantity", 1)))))

        if combo_item.is_combo and len(valid_rows) < 2:
            raise serializers.ValidationError(
                {"combo_components": "Please select at least 2 items for a combo offer."}
            )

        combo_item.combo_items.all().delete()
        total_compare = 0
        summary_parts: list[str] = []
        for idx, (target, qty) in enumerate(valid_rows):
            ComboItem.objects.create(
                combo=combo_item,
                item=target,
                quantity=qty,
                sort_order=idx,
            )
            total_compare += int(target.base_price_paise) * qty
            summary_parts.append(f"{qty}x {target.name}" if qty > 1 else target.name)

        update_fields: list[str] = []
        if total_compare > 0:
            combo_item.combo_compare_price_paise = total_compare
            update_fields.append("combo_compare_price_paise")
        if summary_parts and (
            not combo_item.description or combo_item.description.startswith("Includes: ")
        ):
            combo_item.description = "Includes: " + " + ".join(summary_parts)
            update_fields.append("description")
        if update_fields:
            combo_item.save(update_fields=update_fields)

    def create(self, validated_data):
        components = validated_data.pop("combo_components", None)
        instance = super().create(validated_data)
        self._sync_combo_components(instance, components)
        return instance

    def update(self, instance, validated_data):
        components = validated_data.pop("combo_components", None)
        instance = super().update(instance, validated_data)
        self._sync_combo_components(instance, components)
        return instance

    def get_combo_items(self, obj: MenuItem) -> list[dict]:
        if not obj.is_combo:
            return []
        return [
            {
                "id": str(ci.id),
                "item_id": str(ci.item_id),
                "item_name": ci.item.name,
                "quantity": ci.quantity,
                "price_paise": ci.item.base_price_paise,
                "food_type": ci.item.food_type,
                "image_card": ci.item.image_card,
                "image_thumb": ci.item.image_thumb,
            }
            for ci in obj.combo_items.all()
        ]

    def get_option_groups(self, obj: MenuItem) -> list[dict]:
        links = (
            obj.item_option_groups.select_related("group").prefetch_related("group__options").all()
        )
        return [OptionGroupSerializer(link.group).data for link in links]

    def get_is_available(self, obj: MenuItem) -> bool:
        branch_id = self.context.get("branch_id")
        if not branch_id:
            return True
        avail = obj.branch_availabilities.filter(branch_id=branch_id).first()
        return avail.is_available if avail else True


class BranchItemAvailabilitySerializer(serializers.ModelSerializer):
    item_name = serializers.CharField(source="item.name", read_only=True)
    category_name = serializers.CharField(source="item.category.name", read_only=True)

    class Meta:
        model = BranchItemAvailability
        fields = [
            "id",
            "branch",
            "item",
            "item_name",
            "category_name",
            "is_available",
            "updated_at",
        ]
        read_only_fields = ["id", "updated_at", "item_name", "category_name"]


class FoodCatalogItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = FoodCatalogItem
        fields = [
            "id",
            "item_code",
            "name",
            "name_ta",
            "main_category",
            "subcategory",
            "cuisine",
            "food_type",
            "description",
            "default_price_paise",
            "is_bestseller",
            "image_key",
            "image_card",
            "image_thumb",
        ]
        read_only_fields = fields
