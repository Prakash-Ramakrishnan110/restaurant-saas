class Role:
    PLATFORM_ADMIN = "PLATFORM_ADMIN"
    OWNER = "OWNER"
    BRANCH_MANAGER = "BRANCH_MANAGER"
    CASHIER = "CASHIER"
    WAITER = "WAITER"
    KITCHEN = "KITCHEN"
    INVENTORY_MANAGER = "INVENTORY_MANAGER"
    CLEANER = "CLEANER"
    HELPER = "HELPER"
    HOUSEKEEPING = "HOUSEKEEPING"
    DELIVERY = "DELIVERY"
    SECURITY = "SECURITY"

    CHOICES = [
        (OWNER, "Owner"),
        (BRANCH_MANAGER, "Branch Manager"),
        (CASHIER, "Cashier"),
        (WAITER, "Waiter"),
        (KITCHEN, "Kitchen Staff"),
        (INVENTORY_MANAGER, "Inventory Manager"),
        (CLEANER, "Cleaner"),
        (HELPER, "Helper / Dishwasher"),
        (HOUSEKEEPING, "Housekeeping"),
        (DELIVERY, "Delivery Boy"),
        (SECURITY, "Security"),
    ]

    ALL = {
        PLATFORM_ADMIN,
        OWNER,
        BRANCH_MANAGER,
        CASHIER,
        WAITER,
        KITCHEN,
        INVENTORY_MANAGER,
        CLEANER,
        HELPER,
        HOUSEKEEPING,
        DELIVERY,
        SECURITY,
    }

    # Rank hierarchy for permission delegation (higher number = higher privilege)
    HIERARCHY = {
        PLATFORM_ADMIN: 1000,
        OWNER: 100,
        BRANCH_MANAGER: 50,
        INVENTORY_MANAGER: 20,
        CASHIER: 20,
        WAITER: 20,
        KITCHEN: 20,
        CLEANER: 10,
        HELPER: 10,
        HOUSEKEEPING: 10,
        DELIVERY: 10,
        SECURITY: 10,
    }


class Permission:
    # Business & Tenant
    BUSINESS_VIEW = "business.view"
    BUSINESS_MANAGE = "business.manage"

    # Tenant & Branches
    TENANT_MANAGE = "tenant.manage"
    BRANCH_MANAGE = "branch.manage"
    BRANCH_VIEW = "branch.view"

    # Staff
    STAFF_MANAGE = "staff.manage"
    STAFF_VIEW = "staff.view"

    # Venue, Floor, Area, Tables & QR
    AREA_VIEW = "area.view"
    AREA_MANAGE = "area.manage"
    FLOOR_MANAGE = "floor.manage"
    TABLE_VIEW = "table.view"
    TABLE_MANAGE = "table.manage"
    TABLE_STATUS_UPDATE = "table.status_update"
    TABLE_MERGE = "table.merge"
    TABLE_ASSIGN = "table.assign"
    TABLE_SESSION_OPEN = "table_session.open"
    TABLE_SESSION_CLOSE = "table_session.close"
    QR_VIEW = "qr.view"
    QR_MANAGE = "qr.manage"

    # Core Operations
    MENU_VIEW = "menu.view"
    MENU_MANAGE = "menu.manage"
    MENU_AVAILABILITY = "menu.availability"
    ORDER_CREATE = "order.create"
    ORDER_CANCEL = "order.cancel"
    BILLING_MANAGE = "billing.manage"
    INVOICE_REFUND = "invoice.refund"
    REPORT_VIEW = "report.view"
    PRINTER_REPRINT = "printer.reprint"
    AUDIT_VIEW = "audit.view"

    # Inventory
    INVENTORY_VIEW = "inventory.view"
    INVENTORY_MANAGE = "inventory.manage"
    INVENTORY_RECEIVE = "inventory.receive"
    INVENTORY_WASTE = "inventory.waste"
    INVENTORY_COUNT = "inventory.count"
    INVENTORY_APPROVE = "inventory.approve"
    INVENTORY_COSTS = "inventory.costs"

    # Platform Admin
    PLATFORM_ADMIN = "platform.admin"
