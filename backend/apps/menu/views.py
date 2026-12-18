import json
import uuid
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.db.models import ProtectedError, Q, Sum
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from PIL import Image, ImageOps
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.services import log_audit_event
from apps.core.exceptions import BusinessRuleError
from apps.menu.models import (
    BranchItemAvailability,
    FoodCatalogItem,
    ItemImage,
    ItemOptionGroup,
    ItemVariant,
    MenuCategory,
    MenuItem,
    MenuTranslation,
    OptionGroup,
    UnassignedPhoto,
)
from apps.menu.serializers import (
    BranchItemAvailabilitySerializer,
    FoodCatalogItemSerializer,
    ItemImageSerializer,
    ItemVariantSerializer,
    MenuCategorySerializer,
    MenuItemSerializer,
    MenuTranslationSerializer,
    OptionGroupSerializer,
    UnassignedPhotoSerializer,
)
from apps.menu.services import (
    apply_catalog_photo_if_missing,
    attach_unassigned_photo_to_item,
    bulk_create_menu_items,
    delete_menu_image,
    delete_menu_image_files,
    process_and_store_menu_image,
    sync_item_base_price,
    sync_primary_item_image_fields,
    upload_unassigned_photo,
)
from apps.menu.translation_service import (
    LANGUAGE_MAP,
    LANGUAGE_REGISTRY,
    compute_source_hash,
    get_translation_provider,
    list_translatable_entries,
    mark_translations_outdated,
    publish_all_translations,
    review_all_translations,
    suggest_translations_batch,
    sync_tamil_name_field,
)
from apps.rbac.constants import Permission
from apps.rbac.permissions import ActionPermission, HasTenantPermission, IsPlatformAdmin
from apps.subscriptions.services import enforce_limit
from apps.tenants.models import Branch


def _resolve_tenant_branch_id(request: Any, tenant: Any) -> uuid.UUID | None:
    raw = (
        request.data.get("branch_id")
        or request.data.get("branch")
        or request.query_params.get("branch_id")
        or request.query_params.get("branch")
    )
    if not raw:
        return (
            Branch.unscoped.filter(tenant=tenant, is_active=True)
            .order_by("created_at")
            .values_list("id", flat=True)
            .first()
            or Branch.unscoped.filter(tenant=tenant)
            .order_by("created_at")
            .values_list("id", flat=True)
            .first()
        )
    try:
        parsed = uuid.UUID(str(raw))
    except (ValueError, TypeError):
        raise BusinessRuleError("INVALID_BRANCH", "Invalid branch_id.", status_code=400) from None
    if not Branch.unscoped.filter(id=parsed, tenant=tenant).exists():
        raise BusinessRuleError(
            "INVALID_BRANCH", "Branch does not belong to this tenant.", status_code=400
        )
    return parsed


class MenuCategoryViewSet(viewsets.ModelViewSet):
    serializer_class = MenuCategorySerializer
    permission_classes = [IsAuthenticated, ActionPermission]
    required_permissions = {
        "list": Permission.MENU_VIEW,
        "retrieve": Permission.MENU_VIEW,
        "create": Permission.MENU_MANAGE,
        "update": Permission.MENU_MANAGE,
        "partial_update": Permission.MENU_MANAGE,
        "destroy": Permission.MENU_MANAGE,
        "reorder": Permission.MENU_MANAGE,
    }

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return MenuCategory.objects.none()
        qs = MenuCategory.objects.filter(tenant=tenant).prefetch_related("items")
        branch_id = self.request.query_params.get("branch_id") or self.request.query_params.get(
            "branch"
        )
        if branch_id:
            try:
                bid = uuid.UUID(branch_id)
                qs = qs.filter(branch_id=bid)
            except (ValueError, TypeError):
                pass
        return qs

    def perform_create(self, serializer):
        tenant = self.request.tenant
        branch_id = _resolve_tenant_branch_id(self.request, tenant)
        cat = serializer.save(tenant=tenant, branch_id=branch_id)
        log_audit_event(
            action="menu.category.create",
            entity_type="MenuCategory",
            entity_id=str(cat.id),
            actor=self.request.user,
            tenant=tenant,
            after_state={"name": cat.name},
        )

    def perform_update(self, serializer):
        tenant = self.request.tenant
        instance = self.get_object()
        old_name = instance.name
        cat = serializer.save()
        if cat.name != old_name:
            mark_translations_outdated(
                tenant, MenuTranslation.EntityType.CATEGORY, cat.id, "name", cat.name
            )
        log_audit_event(
            action="menu.category.update",
            entity_type="MenuCategory",
            entity_id=str(cat.id),
            actor=self.request.user,
            tenant=tenant,
            after_state={"name": cat.name, "is_active": cat.is_active},
        )

    def perform_destroy(self, instance):
        if instance.items.exists():
            raise BusinessRuleError(
                "CATEGORY_NOT_EMPTY",
                "Cannot delete a category containing menu items. Reassign or delete the items first.",
                status_code=400,
            )
        tenant = self.request.tenant
        cat_id = str(instance.id)
        cat_name = instance.name
        instance.delete()
        log_audit_event(
            action="menu.category.delete",
            entity_type="MenuCategory",
            entity_id=cat_id,
            actor=self.request.user,
            tenant=tenant,
            before_state={"name": cat_name},
        )

    @action(detail=False, methods=["post"], url_path="reorder")
    def reorder(self, request):
        tenant = request.tenant
        orders = request.data.get("orders", [])  # list of {id: uuid, sort_order: int}
        if isinstance(orders, str):
            try:
                orders = json.loads(orders)
            except Exception:
                orders = []
        for item in orders:
            if isinstance(item, dict) and item.get("id"):
                MenuCategory.objects.filter(tenant=tenant, id=str(item["id"])).update(
                    sort_order=int(item.get("sort_order", 0))
                )
        return Response({"status": "success", "message": "Categories reordered successfully."})


class MenuItemViewSet(viewsets.ModelViewSet):
    serializer_class = MenuItemSerializer
    permission_classes = [IsAuthenticated, ActionPermission]
    required_permissions = {
        "list": Permission.MENU_VIEW,
        "retrieve": Permission.MENU_VIEW,
        "create": Permission.MENU_MANAGE,
        "update": Permission.MENU_MANAGE,
        "partial_update": Permission.MENU_MANAGE,
        "destroy": Permission.MENU_MANAGE,
        "variants": Permission.MENU_MANAGE,
        "option_groups": Permission.MENU_MANAGE,
        "reorder": Permission.MENU_MANAGE,
        "bulk_create": Permission.MENU_MANAGE,
        "upload_image": Permission.MENU_MANAGE,
        "delete_image": Permission.MENU_MANAGE,
        "image": Permission.MENU_MANAGE,
    }

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return MenuItem.objects.none()

        qs = (
            MenuItem.objects.filter(tenant=tenant)
            .select_related("category")
            .prefetch_related(
                "variants",
                "item_option_groups__group__options",
                "branch_availabilities",
                "combo_items__item",
            )
        )

        category_id = self.request.query_params.get("category")
        if category_id:
            try:
                qs = qs.filter(category_id=uuid.UUID(category_id))
            except (ValueError, TypeError):
                pass

        branch_id = self.request.query_params.get("branch_id") or self.request.query_params.get(
            "branch"
        )
        if branch_id:
            try:
                bid = uuid.UUID(branch_id)
                qs = qs.filter(branch_id=bid)
            except (ValueError, TypeError):
                pass

        food_type = self.request.query_params.get("food_type")
        if food_type:
            qs = qs.filter(food_type=food_type)

        is_active = self.request.query_params.get("is_active")
        if is_active is not None:
            qs = qs.filter(is_active=is_active.lower() in ("true", "1"))

        is_bestseller = self.request.query_params.get("is_bestseller")
        if is_bestseller is not None:
            qs = qs.filter(is_bestseller=is_bestseller.lower() in ("true", "1"))

        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(name_ta__icontains=search))

        return qs

    def get_serializer_context(self):
        context = super().get_serializer_context()
        branch_id = self.request.query_params.get("branch")
        if branch_id:
            context["branch_id"] = branch_id
        return context

    def perform_create(self, serializer):
        tenant = self.request.tenant
        category = serializer.validated_data.get("category")
        if category and category.tenant_id != tenant.id:
            raise BusinessRuleError(
                "CATEGORY_NOT_FOUND", "Category does not belong to this tenant.", status_code=400
            )

        current_count = MenuItem.objects.filter(tenant=tenant).count()
        enforce_limit(tenant, "max_menu_items", current_count)

        branch_id = _resolve_tenant_branch_id(self.request, tenant) or (
            category.branch_id if category else None
        )
        item = serializer.save(tenant=tenant, branch_id=branch_id)
        if not item.is_combo:
            apply_catalog_photo_if_missing(item)
        log_audit_event(
            action="menu.item.create",
            entity_type="MenuItem",
            entity_id=str(item.id),
            actor=self.request.user,
            tenant=tenant,
            after_state={
                "name": item.name,
                "base_price_paise": item.base_price_paise,
                "category": item.category.name,
            },
        )

    def perform_update(self, serializer):
        tenant = self.request.tenant
        category = serializer.validated_data.get("category")
        if category and category.tenant_id != tenant.id:
            raise BusinessRuleError(
                "CATEGORY_NOT_FOUND", "Category does not belong to this tenant.", status_code=400
            )

        old_item = self.get_object()
        old_price = old_item.base_price_paise
        old_texts = {
            "name": old_item.name,
            "description": old_item.description,
            "ingredients_note": old_item.ingredients_note,
            "allergen_note": old_item.allergen_note,
        }

        item = serializer.save()
        for fld, prev_val in old_texts.items():
            cur_val = getattr(item, fld, "")
            if cur_val != prev_val:
                mark_translations_outdated(
                    tenant, MenuTranslation.EntityType.ITEM, item.id, fld, cur_val
                )
        details: dict[str, Any] = {"name": item.name, "is_active": item.is_active}
        if old_price != item.base_price_paise:
            details["old_price_paise"] = old_price
            details["new_price_paise"] = item.base_price_paise

        log_audit_event(
            action="menu.item.update",
            entity_type="MenuItem",
            entity_id=str(item.id),
            actor=self.request.user,
            tenant=tenant,
            after_state=details,
        )

    def destroy(self, request, *args, **kwargs):
        tenant = self.request.tenant
        instance = self.get_object()
        item_id = str(instance.id)
        item_name = instance.name
        try:
            instance.delete()
        except ProtectedError:
            instance.is_active = False
            instance.save(update_fields=["is_active", "updated_at"])
            log_audit_event(
                action="menu.item.archive",
                entity_type="MenuItem",
                entity_id=item_id,
                actor=self.request.user,
                tenant=tenant,
                before_state={"name": item_name, "reason": "has_existing_orders"},
            )
            return Response(
                {
                    "archived": True,
                    "message": (
                        f'"{item_name}" is used in past orders, so it was archived (hidden from '
                        f"customers & POS) to keep your sales bills intact."
                    ),
                },
                status=status.HTTP_200_OK,
            )

        delete_menu_image_files(instance)
        log_audit_event(
            action="menu.item.delete",
            entity_type="MenuItem",
            entity_id=item_id,
            actor=self.request.user,
            tenant=tenant,
            before_state={"name": item_name},
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["put"], url_path="variants")
    def variants(self, request, pk=None):
        item = self.get_object()
        variants_data = request.data.get("variants", [])
        if isinstance(variants_data, str):
            try:
                variants_data = json.loads(variants_data)
            except Exception:
                variants_data = []

        # Validate exactly one default if list is non-empty
        default_count = sum(
            1 for v in variants_data if isinstance(v, dict) and v.get("is_default", False)
        )
        if variants_data and default_count > 1:
            raise BusinessRuleError(
                "MULTIPLE_DEFAULT_VARIANTS",
                "Only one variant can be marked as default.",
                status_code=400,
            )

        # Replace variants
        item.variants.all().delete()
        created_variants = []
        for idx, v in enumerate(variants_data):
            if not isinstance(v, dict):
                continue
            var = ItemVariant.objects.create(
                item=item,
                name=v.get("name", "").strip(),
                name_ta=v.get("name_ta", "").strip(),
                price_paise=v.get("price_paise", 0),
                is_default=bool(v.get("is_default", False) or (idx == 0 and default_count == 0)),
                sort_order=v.get("sort_order", idx),
            )
            created_variants.append(var)

        # Synchronize base price
        sync_item_base_price(item)

        log_audit_event(
            action="menu.item.variants_update",
            entity_type="MenuItem",
            entity_id=str(item.id),
            actor=request.user,
            tenant=request.tenant,
            after_state={"variant_count": len(created_variants)},
        )

        return Response(ItemVariantSerializer(created_variants, many=True).data)

    @action(detail=True, methods=["put"], url_path="option-groups")
    def option_groups(self, request, pk=None):
        item = self.get_object()
        group_ids = request.data.get("group_ids", [])  # list of UUIDs
        if isinstance(group_ids, str):
            try:
                group_ids = json.loads(group_ids)
            except Exception:
                group_ids = []

        # Validate all groups belong to tenant
        groups = OptionGroup.objects.filter(tenant=request.tenant, id__in=group_ids)
        if len(groups) != len(group_ids):
            raise BusinessRuleError(
                "INVALID_OPTION_GROUPS",
                "One or more option groups do not exist or belong to another venue.",
                status_code=400,
            )

        item.item_option_groups.all().delete()
        for idx, grp in enumerate(groups):
            ItemOptionGroup.objects.create(item=item, group=grp, sort_order=idx)

        log_audit_event(
            action="menu.item.option_groups_update",
            entity_type="MenuItem",
            entity_id=str(item.id),
            actor=request.user,
            tenant=request.tenant,
            after_state={"group_count": len(groups)},
        )

        return Response({"status": "success", "message": "Option groups updated."})

    @action(detail=False, methods=["post"], url_path="bulk-create")
    def bulk_create(self, request):
        items_data = request.data.get("items", [])
        if isinstance(items_data, str):
            try:
                items_data = json.loads(items_data)
            except Exception:
                items_data = []
        if not items_data:
            raise BusinessRuleError(
                "EMPTY_PAYLOAD", "No items provided for bulk creation.", status_code=400
            )

        created = bulk_create_menu_items(
            tenant=request.tenant,
            items_data=items_data,
            user=request.user,
        )
        return Response(
            {
                "status": "success",
                "created_count": len(created),
                "items": MenuItemSerializer(created, many=True).data,
            },
            status=status.HTTP_201_CREATED,
        )

    @action(
        detail=True,
        methods=["post", "delete"],
        url_path="image",
        parser_classes=[MultiPartParser, FormParser, JSONParser],
    )
    def image(self, request, pk=None):
        item = self.get_object()
        if request.method.lower() == "delete":
            delete_menu_image(item, user=request.user)
            return Response({"status": "success", "message": "Image removed."})

        file_obj = request.FILES.get("image")
        if not file_obj:
            raise BusinessRuleError(
                "NO_FILE_PROVIDED",
                "Please provide an image file in the 'image' field.",
                status_code=400,
            )

        focus_x = float(request.data.get("focus_x", 0.5))
        focus_y = float(request.data.get("focus_y", 0.5))

        res = process_and_store_menu_image(
            tenant=request.tenant,
            item=item,
            file_obj=file_obj,
            focus_x=focus_x,
            focus_y=focus_y,
            user=request.user,
        )
        return Response(res, status=status.HTTP_200_OK)


class OptionGroupViewSet(viewsets.ModelViewSet):
    serializer_class = OptionGroupSerializer
    permission_classes = [IsAuthenticated, ActionPermission]
    required_permissions = {
        "list": Permission.MENU_VIEW,
        "retrieve": Permission.MENU_VIEW,
        "create": Permission.MENU_MANAGE,
        "update": Permission.MENU_MANAGE,
        "partial_update": Permission.MENU_MANAGE,
        "destroy": Permission.MENU_MANAGE,
    }

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return OptionGroup.objects.none()
        return OptionGroup.objects.filter(tenant=tenant).prefetch_related("options")

    def perform_create(self, serializer):
        tenant = self.request.tenant
        group = serializer.save(tenant=tenant)
        log_audit_event(
            action="menu.option_group.create",
            entity_type="OptionGroup",
            entity_id=str(group.id),
            actor=self.request.user,
            tenant=tenant,
            after_state={"name": group.name},
        )

    def perform_destroy(self, instance):
        tenant = self.request.tenant
        grp_id = str(instance.id)
        instance.delete()
        log_audit_event(
            action="menu.option_group.delete",
            entity_type="OptionGroup",
            entity_id=grp_id,
            actor=self.request.user,
            tenant=tenant,
        )


class BranchItemAvailabilityViewSet(viewsets.ModelViewSet):
    serializer_class = BranchItemAvailabilitySerializer
    permission_classes = [IsAuthenticated, ActionPermission]
    required_permissions = {
        "create": Permission.MENU_AVAILABILITY,
        "update": Permission.MENU_AVAILABILITY,
        "partial_update": Permission.MENU_AVAILABILITY,
        "destroy": Permission.MENU_AVAILABILITY,
        "toggle": Permission.MENU_AVAILABILITY,
        "bulk_toggle": Permission.MENU_AVAILABILITY,
    }

    @action(detail=False, methods=["get"], url_path="outlets")
    def outlets(self, request):
        """Return active outlets accessible for availability management."""
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response({"results": []})
        qs = Branch.objects.filter(tenant=tenant, is_active=True).order_by("name")
        user_membership = getattr(request, "membership", None)
        if user_membership and user_membership.branches.exists():
            qs = qs.filter(id__in=user_membership.branches.values_list("id", flat=True))
        return Response({"results": [{"id": str(b.id), "name": b.name} for b in qs]})

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return BranchItemAvailability.objects.none()
        qs = BranchItemAvailability.objects.filter(tenant=tenant).select_related(
            "branch", "item", "item__category"
        )
        branch_id = self.request.query_params.get("branch")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        return qs.order_by("id")

    @action(detail=False, methods=["post"], url_path="toggle")
    def toggle(self, request):
        tenant = request.tenant
        branch_id = request.data.get("branch")
        item_id = request.data.get("item")
        is_available = request.data.get("is_available", True)

        if not branch_id or not item_id:
            raise BusinessRuleError(
                "INVALID_PAYLOAD", "Branch and Item IDs are required.", status_code=400
            )

        record, created = BranchItemAvailability.objects.update_or_create(
            tenant=tenant,
            branch_id=branch_id,
            item_id=item_id,
            defaults={
                "is_available": is_available,
                "updated_by": request.user,
            },
        )

        log_audit_event(
            action="menu.availability.toggle",
            entity_type="MenuItem",
            entity_id=str(item_id),
            actor=request.user,
            tenant=tenant,
            after_state={"branch_id": str(branch_id), "is_available": is_available},
        )

        return Response(BranchItemAvailabilitySerializer(record).data)

    @action(detail=False, methods=["post"], url_path="bulk-toggle")
    def bulk_toggle(self, request):
        tenant = request.tenant
        branch_id = request.data.get("branch")
        item_ids = request.data.get("item_ids", [])
        is_available = request.data.get("is_available", True)

        if not branch_id or not item_ids:
            raise BusinessRuleError(
                "INVALID_PAYLOAD", "Branch and item_ids are required.", status_code=400
            )

        for item_id in item_ids:
            BranchItemAvailability.objects.update_or_create(
                tenant=tenant,
                branch_id=branch_id,
                item_id=item_id,
                defaults={"is_available": is_available, "updated_by": request.user},
            )

        log_audit_event(
            action="menu.availability.bulk_toggle",
            entity_type="Branch",
            entity_id=str(branch_id),
            actor=request.user,
            tenant=tenant,
            after_state={"item_count": len(item_ids), "is_available": is_available},
        )

        return Response(
            {"status": "success", "updated_count": len(item_ids), "is_available": is_available}
        )


class FullMenuView(APIView):
    """Constant query-count read-only active menu endpoint for customer QR and staff ordering."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: serializers.DictField()})
    def get(self, request):
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response({"categories": []})

        branch_id = request.query_params.get("branch") or request.query_params.get("branch_id")

        # 1. Fetch categories
        cat_qs = MenuCategory.objects.filter(tenant=tenant, is_active=True)
        if branch_id:
            try:
                bid = uuid.UUID(branch_id)
                cat_qs = cat_qs.filter(branch_id=bid)
            except (ValueError, TypeError):
                pass
        categories = list(cat_qs.order_by("sort_order", "name"))
        cat_ids = [c.id for c in categories]

        # 2. Fetch items with variants & option groups in constant queries
        item_qs = MenuItem.objects.filter(tenant=tenant, category_id__in=cat_ids, is_active=True)
        if branch_id:
            try:
                bid = uuid.UUID(branch_id)
                item_qs = item_qs.filter(branch_id=bid)
            except (ValueError, TypeError):
                pass
        items = list(
            item_qs.select_related("category")
            .prefetch_related(
                "variants",
                "item_option_groups__group__options",
                "branch_availabilities",
            )
            .order_by("sort_order", "name")
        )

        # Build items by category mapping
        items_by_cat: dict[Any, list[dict]] = {c.id: [] for c in categories}
        for it in items:
            is_avail = True
            if branch_id:
                avail_rec = next(
                    (
                        b
                        for b in it.branch_availabilities.all()
                        if str(b.branch_id) == str(branch_id)
                    ),
                    None,
                )
                if avail_rec:
                    is_avail = avail_rec.is_available

            items_by_cat[it.category_id].append(
                {
                    "id": str(it.id),
                    "name": it.name,
                    "name_ta": it.name_ta,
                    "description": it.description,
                    "description_ta": it.description_ta,
                    "base_price_paise": it.base_price_paise,
                    "food_type": it.food_type,
                    "prep_minutes": it.prep_minutes,
                    "is_bestseller": it.is_bestseller,
                    "image_card": it.image_card,
                    "image_thumb": it.image_thumb,
                    "is_available": is_avail,
                    "variants": [
                        {
                            "id": str(v.id),
                            "name": v.name,
                            "name_ta": v.name_ta,
                            "price_paise": v.price_paise,
                            "is_default": v.is_default,
                        }
                        for v in it.variants.all()
                    ],
                    "option_groups": [
                        {
                            "id": str(link.group.id),
                            "name": link.group.name,
                            "name_ta": link.group.name_ta,
                            "min_select": link.group.min_select,
                            "max_select": link.group.max_select,
                            "options": [
                                {
                                    "id": str(o.id),
                                    "name": o.name,
                                    "name_ta": o.name_ta,
                                    "price_delta_paise": o.price_delta_paise,
                                    "is_default": o.is_default,
                                }
                                for o in link.group.options.filter(is_active=True)
                            ],
                        }
                        for link in it.item_option_groups.all()
                        if link.group.is_active
                    ],
                }
            )

        data = [
            {
                "id": str(c.id),
                "name": c.name,
                "name_ta": c.name_ta,
                "items": items_by_cat.get(c.id, []),
            }
            for c in categories
        ]

        return Response({"categories": data})


class MenuItemGalleryView(APIView):
    """Manage up to 5 gallery images on a MenuItem (reorder, set primary, delete)."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.MENU_MANAGE)]

    def post(self, request, item_id, image_id=None, action_name=None):
        tenant = request.tenant
        item = MenuItem.objects.filter(tenant=tenant, id=item_id).first()
        if not item:
            raise BusinessRuleError("NOT_FOUND", "Menu item not found.", status_code=404)

        if action_name == "reorder":
            order_ids = request.data.get("image_ids", [])
            for idx, img_id in enumerate(order_ids):
                ItemImage.objects.filter(item=item, id=img_id).update(position=idx)
            sync_primary_item_image_fields(item)
            return Response(ItemImageSerializer(item.gallery_images.all(), many=True).data)

        if action_name == "set_primary":
            img = ItemImage.objects.filter(item=item, id=image_id).first()
            if not img:
                raise BusinessRuleError("NOT_FOUND", "Image not found.", status_code=404)
            ItemImage.objects.filter(item=item).update(is_primary=False)
            img.is_primary = True
            img.position = 0
            img.save(update_fields=["is_primary", "position", "updated_at"])
            sync_primary_item_image_fields(item)
            return Response(ItemImageSerializer(item.gallery_images.all(), many=True).data)

        raise BusinessRuleError("INVALID_ACTION", "Unsupported gallery action.", status_code=400)

    def delete(self, request, item_id, image_id):
        tenant = request.tenant
        item = MenuItem.objects.filter(tenant=tenant, id=item_id).first()
        if not item:
            raise BusinessRuleError("NOT_FOUND", "Menu item not found.", status_code=404)
        img = ItemImage.objects.filter(item=item, id=image_id).first()
        if not img:
            raise BusinessRuleError("NOT_FOUND", "Image not found.", status_code=404)
        img.delete()
        if not item.gallery_images.filter(is_primary=True).exists():
            first = item.gallery_images.order_by("position", "created_at").first()
            if first:
                first.is_primary = True
                first.save(update_fields=["is_primary", "updated_at"])
        sync_primary_item_image_fields(item)
        return Response(status=status.HTTP_204_NO_CONTENT)


class BulkPhotoUploadView(APIView):
    """POST /api/v1/menu/photos/bulk-upload/ — uploads up to 50 files into Unassigned tray with proposed item matches."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.MENU_MANAGE)]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        files = request.FILES.getlist("files") or request.FILES.getlist("file")
        if not files:
            raise BusinessRuleError("NO_FILES", "No image files provided.", status_code=400)
        if len(files) > 50:
            raise BusinessRuleError(
                "BATCH_LIMIT_EXCEEDED",
                "Maximum 50 files per bulk upload batch.",
                status_code=400,
            )

        tenant = request.tenant
        results = []
        errors = []
        for f in files:
            try:
                photo = upload_unassigned_photo(tenant=tenant, file_obj=f, user=request.user)
                results.append(UnassignedPhotoSerializer(photo).data)
            except BusinessRuleError as exc:
                errors.append(
                    {
                        "filename": getattr(f, "name", "unknown"),
                        "code": exc.error_code,
                        "message": str(exc.detail),
                    }
                )
            except Exception as exc:
                errors.append(
                    {
                        "filename": getattr(f, "name", "unknown"),
                        "code": "UPLOAD_FAILED",
                        "message": str(exc),
                    }
                )

        return Response(
            {"uploaded": results, "errors": errors},
            status=status.HTTP_201_CREATED if results else status.HTTP_400_BAD_REQUEST,
        )


class UnassignedPhotoListView(APIView):
    """GET /api/v1/menu/photos/unassigned/ & POST /apply-likely/."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.MENU_MANAGE)]

    def get(self, request):
        photos = UnassignedPhoto.objects.filter(tenant=request.tenant).select_related(
            "proposed_item"
        )
        return Response(UnassignedPhotoSerializer(photos, many=True).data)

    def post(self, request):
        photo_ids = request.data.get("photo_ids") or []
        qs = UnassignedPhoto.objects.filter(
            tenant=request.tenant,
            match_tier=UnassignedPhoto.MatchTier.LIKELY,
            proposed_item__isnull=False,
        ).select_related("proposed_item")
        if photo_ids:
            qs = qs.filter(id__in=photo_ids)

        attached = 0
        skipped = []
        for photo in qs:
            try:
                if photo.proposed_item:
                    attach_unassigned_photo_to_item(
                        photo=photo, item=photo.proposed_item, user=request.user
                    )
                    attached += 1
            except BusinessRuleError as exc:
                skipped.append({"photo_id": str(photo.id), "message": str(exc.detail)})
        return Response({"attached_count": attached, "skipped": skipped})


class UnassignedPhotoDetailView(APIView):
    """Attach or delete a specific UnassignedPhoto."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.MENU_MANAGE)]

    def post(self, request, photo_id):
        photo = UnassignedPhoto.objects.filter(tenant=request.tenant, id=photo_id).first()
        if not photo:
            raise BusinessRuleError("NOT_FOUND", "Unassigned photo not found.", status_code=404)

        item_id = request.data.get("item_id")
        try:
            uuid.UUID(str(item_id))
        except (ValueError, TypeError):
            raise BusinessRuleError(
                "INVALID_REFERENCE", "Invalid menu item reference.", status_code=400
            ) from None

        item = MenuItem.objects.filter(tenant=request.tenant, id=item_id).first()
        if not item:
            raise BusinessRuleError(
                "INVALID_REFERENCE", "Invalid menu item reference.", status_code=400
            )

        img = attach_unassigned_photo_to_item(photo=photo, item=item, user=request.user)
        return Response(ItemImageSerializer(img).data, status=status.HTTP_201_CREATED)

    def delete(self, request, photo_id):
        photo = UnassignedPhoto.objects.filter(tenant=request.tenant, id=photo_id).first()
        if not photo:
            raise BusinessRuleError("NOT_FOUND", "Unassigned photo not found.", status_code=404)
        photo.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MenuTranslationView(APIView):
    """Stage B2: Language registry & OWNER/BRANCH_MANAGER translation workflow."""

    permission_classes = [IsAuthenticated]

    def _require_owner_or_manager(self, request):
        from apps.accounts.models import Membership

        m = Membership.objects.filter(
            tenant=request.tenant, user_id=request.user.pk, is_active=True
        ).first()
        if not m or m.role not in ("OWNER", "BRANCH_MANAGER"):
            raise BusinessRuleError(
                "PERMISSION_DENIED",
                "Only Owners and Branch Managers can manage menu translations.",
                status_code=403,
            )

    def get(self, request):
        self._require_owner_or_manager(request)
        language = str(request.query_params.get("language") or "ta")
        status_filter = str(request.query_params.get("status") or "")
        if language not in LANGUAGE_MAP:
            raise BusinessRuleError(
                "INVALID_LANGUAGE", f"Unsupported language '{language}'.", status_code=400
            )

        branch_id = (
            request.query_params.get("branch_id") or request.query_params.get("branch") or None
        )
        entries = list_translatable_entries(
            request.tenant, language, status_filter=status_filter, branch_id=branch_id
        )
        provider = get_translation_provider()
        return Response(
            {
                "language": language,
                "provider_available": provider.is_automated,
                "languages": [
                    {
                        "code": lang.code,
                        "english_name": lang.english_name,
                        "native_name": lang.native_name,
                        "direction": lang.direction,
                        "chrome_ready": lang.chrome_ready,
                    }
                    for lang in LANGUAGE_REGISTRY
                ],
                "entries": entries,
            }
        )

    def post(self, request, action_name="upsert"):
        self._require_owner_or_manager(request)
        tenant = request.tenant

        if action_name == "suggest":
            language = str(request.data.get("language") or "ta")
            if language not in LANGUAGE_MAP:
                raise BusinessRuleError(
                    "INVALID_LANGUAGE", "Unsupported language.", status_code=400
                )
            result = suggest_translations_batch(tenant=tenant, language=language)
            return Response(result)

        if action_name == "review_all":
            language = str(request.data.get("language") or "ta")
            if language not in LANGUAGE_MAP:
                raise BusinessRuleError(
                    "INVALID_LANGUAGE", "Unsupported language.", status_code=400
                )
            result = review_all_translations(
                tenant=tenant, language=language, reviewer=request.user
            )
            log_audit_event(
                action="menu.translation.review_all",
                entity_type="MenuTranslation",
                entity_id=language,
                actor=request.user,
                tenant=tenant,
                after_state={"language": language, "reviewed_count": result["reviewed_count"]},
            )
            return Response(result)

        if action_name == "publish_all":
            language = str(request.data.get("language") or "ta")
            if language not in LANGUAGE_MAP:
                raise BusinessRuleError(
                    "INVALID_LANGUAGE", "Unsupported language.", status_code=400
                )
            result = publish_all_translations(
                tenant=tenant, language=language, reviewer=request.user
            )
            log_audit_event(
                action="menu.translation.publish_all",
                entity_type="MenuTranslation",
                entity_id=language,
                actor=request.user,
                tenant=tenant,
                after_state={"language": language, "published_count": result["published_count"]},
            )
            return Response(result)

        entity_type = str(request.data.get("entity_type") or "")
        entity_id = request.data.get("entity_id")
        language = str(request.data.get("language") or "ta")
        field = str(request.data.get("field") or "")
        text = str(request.data.get("text") or "")
        original_text = str(request.data.get("original_text") or "")

        if language not in LANGUAGE_MAP:
            raise BusinessRuleError("INVALID_LANGUAGE", "Unsupported language.", status_code=400)

        if action_name == "publish" and field in ("ingredients_note", "allergen_note"):
            if not bool(request.data.get("allergen_confirmed", False)):
                raise BusinessRuleError(
                    "ALLERGEN_CONFIRMATION_REQUIRED",
                    "Please confirm 'I checked this information' before publishing ingredients or allergen notes.",
                    status_code=400,
                )

        next_status = MenuTranslation.Status.DRAFT
        if action_name == "review":
            next_status = MenuTranslation.Status.REVIEWED
        elif action_name == "publish":
            next_status = MenuTranslation.Status.PUBLISHED

        tr, _created = MenuTranslation.objects.update_or_create(
            tenant=tenant,
            entity_type=entity_type,
            entity_id=entity_id,
            language=language,
            field=field,
            defaults={
                "text": text,
                "status": next_status,
                "source": MenuTranslation.Source.MANUAL,
                "source_hash": compute_source_hash(original_text),
                "reviewed_by": request.user if action_name in ("review", "publish") else None,
                "reviewed_at": timezone.now() if action_name in ("review", "publish") else None,
            },
        )
        if action_name == "publish" and language == "ta":
            sync_tamil_name_field(
                tenant=tenant,
                entity_type=entity_type,
                entity_id=entity_id,
                field=field,
                text=text,
            )
        log_audit_event(
            action=f"menu.translation.{action_name}",
            entity_type="MenuTranslation",
            entity_id=str(tr.id),
            actor=request.user,
            tenant=tenant,
            after_state={"language": language, "field": field, "status": next_status},
        )
        return Response(MenuTranslationSerializer(tr).data)


class _IsPlatformAdminOrMenuViewer(BasePermission):
    def has_permission(self, request: Any, view: Any) -> bool:
        if getattr(request.user, "is_platform_admin", False):
            return True
        return HasTenantPermission(Permission.MENU_VIEW)().has_permission(request, view)


class FoodCatalogListView(APIView):
    """Search and browse the global Master Food Catalogue."""

    permission_classes = [IsAuthenticated, _IsPlatformAdminOrMenuViewer]

    @extend_schema(responses={200: FoodCatalogItemSerializer(many=True)})
    def get(self, request):
        q = str(request.query_params.get("q") or "").strip()
        category = str(request.query_params.get("category") or "").strip()
        food_type = str(request.query_params.get("food_type") or "").strip()
        unique_only = str(request.query_params.get("unique_only") or "").strip() in ("1", "true")
        try:
            limit = max(1, min(100, int(request.query_params.get("limit", 40))))
        except (TypeError, ValueError):
            limit = 40
        try:
            offset = max(0, int(request.query_params.get("offset", 0)))
        except (TypeError, ValueError):
            offset = 0

        qs = FoodCatalogItem.objects.all()
        if q:
            qs = qs.filter(
                Q(name__icontains=q)
                | Q(name_ta__icontains=q)
                | Q(subcategory__icontains=q)
                | Q(item_code__icontains=q)
            )
        if category:
            qs = qs.filter(main_category__iexact=category)
        if food_type:
            qs = qs.filter(food_type=food_type)
        if unique_only:
            qs = qs.filter(image_card__startswith="/media/catalog/FE")

        total = qs.count()
        items = qs[offset : offset + limit]
        categories = list(
            FoodCatalogItem.objects.values_list("main_category", flat=True)
            .distinct()
            .order_by("main_category")
        )
        unique_image_count = FoodCatalogItem.objects.filter(
            image_card__startswith="/media/catalog/FE"
        ).count()
        return Response(
            {
                "count": total,
                "unique_image_count": unique_image_count,
                "categories": categories,
                "results": FoodCatalogItemSerializer(items, many=True).data,
            }
        )


class FoodCatalogUploadImageView(APIView):
    """Upload or replace a dish photo on a Master Food Catalogue item."""

    permission_classes = [IsAuthenticated, IsPlatformAdmin]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(responses={200: FoodCatalogItemSerializer})
    def post(self, request, catalog_id):
        catalog_item = FoodCatalogItem.objects.filter(id=catalog_id).first()
        if not catalog_item:
            raise BusinessRuleError("NOT_FOUND", "Catalog item not found.", status_code=404)

        upload = request.FILES.get("image")
        if not upload:
            raise BusinessRuleError("IMAGE_REQUIRED", "An image file is required.", status_code=400)

        try:
            img = Image.open(upload).convert("RGB")
        except Exception:
            raise BusinessRuleError(
                "INVALID_IMAGE", "Uploaded file is not a valid image.", status_code=400
            ) from None

        out_dir = settings.MEDIA_ROOT / "catalog"
        out_dir.mkdir(parents=True, exist_ok=True)
        code = catalog_item.item_code
        ImageOps.fit(img, (800, 600), method=Image.Resampling.LANCZOS).save(
            out_dir / f"{code}_card.webp", "WEBP", quality=84
        )
        ImageOps.fit(img, (300, 300), method=Image.Resampling.LANCZOS).save(
            out_dir / f"{code}_thumb.webp", "WEBP", quality=82
        )
        catalog_item.image_card = f"/media/catalog/{code}_card.webp"
        catalog_item.image_thumb = f"/media/catalog/{code}_thumb.webp"
        catalog_item.save(update_fields=["image_card", "image_thumb", "updated_at"])
        return Response(FoodCatalogItemSerializer(catalog_item).data)


class FoodCatalogAddToMenuView(APIView):
    """Add a global Master Food Catalogue item into the tenant's active menu."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.MENU_MANAGE)]

    @extend_schema(responses={201: MenuItemSerializer})
    def post(self, request, catalog_id):
        catalog_item = FoodCatalogItem.objects.filter(id=catalog_id).first()
        if not catalog_item:
            raise BusinessRuleError("NOT_FOUND", "Catalog item not found.", status_code=404)

        tenant = request.tenant
        branch_id = _resolve_tenant_branch_id(request, tenant)
        category_id = request.data.get("category_id")
        if category_id:
            category = MenuCategory.objects.filter(tenant=tenant, id=category_id).first()
            if not category:
                raise BusinessRuleError(
                    "INVALID_REFERENCE", "Menu category not found.", status_code=400
                )
            if branch_id is None and category.branch_id:
                branch_id = category.branch_id
        else:
            category, _ = MenuCategory.objects.get_or_create(
                tenant=tenant,
                branch_id=branch_id,
                name=catalog_item.main_category[:100],
                defaults={"is_active": True},
            )

        existing_qs = MenuItem.objects.filter(
            tenant=tenant, category=category, name__iexact=catalog_item.name
        )
        existing = (
            existing_qs.filter(branch_id=branch_id).first()
            if branch_id is not None
            else existing_qs.filter(branch__isnull=True).first()
        )
        if existing:
            return Response(
                MenuItemSerializer(existing).data,
                status=status.HTTP_200_OK,
            )

        enforce_limit(tenant, "menu_items", MenuItem.objects.filter(tenant=tenant).count())

        raw_price = request.data.get("base_price_paise")
        if raw_price is not None:
            try:
                price_paise = max(0, int(raw_price))
            except (TypeError, ValueError):
                raise BusinessRuleError(
                    "INVALID_PRICE",
                    "base_price_paise must be a non-negative integer.",
                    status_code=400,
                ) from None
        else:
            price_paise = catalog_item.default_price_paise or 0

        item = MenuItem.objects.create(
            tenant=tenant,
            branch_id=branch_id,
            category=category,
            name=catalog_item.name,
            name_ta=catalog_item.name_ta,
            description=catalog_item.description,
            food_type=catalog_item.food_type,
            base_price_paise=price_paise,
            is_bestseller=catalog_item.is_bestseller,
            image_original=catalog_item.image_card,
            image_card=catalog_item.image_card,
            image_thumb=catalog_item.image_thumb,
        )
        log_audit_event(
            action="menu.item.created_from_catalog",
            entity_type="MenuItem",
            entity_id=str(item.id),
            actor=request.user,
            tenant=tenant,
            after_state={"catalog_code": catalog_item.item_code, "name": item.name},
        )
        return Response(MenuItemSerializer(item).data, status=status.HTTP_201_CREATED)


class TopMenuItemsResponseItemSerializer(serializers.Serializer[dict[str, Any]]):
    menu_item_id = serializers.UUIDField()
    count = serializers.IntegerField()


class TopMenuItemsResponseSerializer(serializers.Serializer[dict[str, Any]]):
    items = TopMenuItemsResponseItemSerializer(many=True)


class TopMenuItemsView(APIView):
    """Returns up to 8 most-ordered menu item IDs and counts in the last 14 days."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: TopMenuItemsResponseSerializer})
    def get(self, request: Any) -> Response:
        from apps.orders.models import OrderItem, OrderStatus
        from apps.tenants.models import Branch

        tenant = getattr(request, "tenant", None)
        if not tenant:
            raise BusinessRuleError(
                "TENANT_REQUIRED",
                "Active restaurant context is required.",
                status_code=403,
            )

        branch_param = request.query_params.get("branch")
        qs = OrderItem.objects.filter(
            order__tenant=tenant,
            order__placed_at__gte=timezone.now() - timedelta(days=14),
        ).exclude(order__status=OrderStatus.CANCELLED)

        if branch_param:
            try:
                branch_uuid = uuid.UUID(str(branch_param))
            except ValueError:
                raise BusinessRuleError(
                    "INVALID_REFERENCE",
                    "Invalid branch reference.",
                    status_code=400,
                ) from None
            if not Branch.objects.filter(id=branch_uuid, tenant=tenant).exists():
                raise BusinessRuleError(
                    "INVALID_REFERENCE",
                    "Invalid branch reference.",
                    status_code=400,
                )
            qs = qs.filter(order__branch_id=branch_uuid)

        rows = (
            qs.values("menu_item_id").annotate(total_qty=Sum("quantity")).order_by("-total_qty")[:8]
        )
        payload = [
            {"menu_item_id": str(r["menu_item_id"]), "count": int(r["total_qty"] or 0)}
            for r in rows
            if r.get("menu_item_id")
        ]
        return Response({"items": payload})
