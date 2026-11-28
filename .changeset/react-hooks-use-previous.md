---
"@chalidade/react-hooks": minor
---

`usePrevious` sekarang mengembalikan nilai **berbeda** sebelumnya dan ditulis ulang dengan pola state dari dokumentasi React, bukan `useRef` yang dibaca saat render. Re-render yang tidak mengubah `value` tidak lagi membuat hasilnya sama dengan `value`. Ini perubahan perilaku, jadi ditandai minor (paket masih 0.x).
