# Firestore Security Specification (Storefront + AI Manager)

## 1. Data Invariants
1. **Store Profiles (`/storeProfiles/{userId}`) & User Profiles (`/users/{userId}`)**: Strictly isolated to `request.auth.uid == userId`; listing is disabled.
2. **Products (`/products/{productId}`)**: Every product belongs to `ownerId == request.auth.uid`, with strict numeric price (`>= 0`) and stock (`>= 0`) validation, bounded string lengths, and immutable `id`, `ownerId`, and `createdAt`.
3. **Orders (`/orders/{orderId}`) & Customer Inquiries (`/customerInquiries/{inquiryId}`)**: Owned by `ownerId == request.auth.uid` with validated status transitions (`new -> confirmed -> shipped`, `draft -> replied`). Once an order reaches `shipped`, terminal status locking blocks further status changes.
4. **Conversations, Messages & Image History**: Owned by `ownerId == request.auth.uid` with parent existence verified for messages.

## 2. Adversarial Test Vectors ("Dirty Dozen")
1. Unauthenticated read/write on `/products` -> PERMISSION_DENIED
2. Negative product price (`price: -10`) or negative stock -> PERMISSION_DENIED
3. Identity spoofing (`ownerId != request.auth.uid`) on `/products` or `/orders` -> PERMISSION_DENIED
4. Shadow field injection (`discountOverride: true`) on `/products` -> PERMISSION_DENIED
5. Oversized `description` (`> 2000` chars) on `/products` -> PERMISSION_DENIED
6. Cross-user `list` query on `/orders` or `/customerInquiries` -> PERMISSION_DENIED
7. Unverified email write on `/storeProfiles` -> PERMISSION_DENIED
8. Client-forged `createdAt` timestamp on `/orders` -> PERMISSION_DENIED
9. Terminal state mutation on a `shipped` order -> PERMISSION_DENIED
10. Invalid channel enum (`"telegram"`) on `/customerInquiries` -> PERMISSION_DENIED
11. Listing `/storeProfiles` or `/users` -> PERMISSION_DENIED
12. Mutating immutable `ownerId` during product update -> PERMISSION_DENIED
