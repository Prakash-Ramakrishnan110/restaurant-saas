# Staff Mobile Alert Copy Catalog

Source module: `frontend/src/native/notificationCopy.ts`

## Privacy Rules
- Lock-screen notifications use **only** a fixed phrase + table/token label (or order count).
- **Never** include guest names, kitchen notes, dish names, or prices.
- Counter venues use `Token` and **never** the word `table` in English or Tamil.

## Bilingual Strings

> All Tamil strings below are marked **`needs native review`** until reviewed by a native Tamil speaker.

| Event Key | English Title | English Body | Tamil Title (`needs native review`) | Tamil Body (`needs native review`) |
|---|---|---|---|---|
| `order_ready` | `Table 4 ready` | `Tap to open Ready to serve` | `Table 4 தயார்` | `தயார் திரையைத் திறக்க தட்டவும்` |
| `token_ready` | `Token 12 ready` | `Tap to open Ready for pickup` | `Token 12 தயார்` | `பெறுதல் திரையைத் திறக்க தட்டவும்` |
| `new_order` | `New order T4` | `Tap to open Orders` | `புதிய ஆர்டர் T4` | `ஆர்டர் திரையைத் திறக்க தட்டவும்` |
| `order_needs_approval` | `Order needs approval T4` | `Tap to open Requests` | `அனுமதி தேவை T4` | `அழைப்பு திரையைத் திறக்க தட்டவும்` |
| `need_water` | `Table 6 needs water` | `Tap to open Requests` | `Table 6 தண்ணீர் தேவை` | `அழைப்பு திரையைத் திறக்க தட்டவும்` |
| `need_bill` | `Table 6 wants the bill` | `Tap to open Requests` | `Table 6 பில் கேட்கிறார்` | `அழைப்பு திரையைத் திறக்க தட்டவும்` |
| `late_ticket` | `Late ticket T1` | `Tap to open Kitchen` | `தாமதமான டிக்கெட் T1` | `சமையல் திரையைத் திறக்க தட்டவும்` |
| `multi_new_orders` | `3 new orders` | `Tap to open Orders` | `3 புதிய ஆர்டர்கள்` | `ஆர்டர் திரையைத் திறக்க தட்டவும்` |
