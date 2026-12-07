---
"@chalidade/ui": minor
---

Komponen baru `Menu` (`Menu`, `MenuButton`, `MenuList`, `MenuItem`) sesuai pola APG "Menu Button": `aria-haspopup`/`aria-expanded`/`aria-controls`, menu diberi nama oleh tombolnya, roving focus ke item, panah berputar, Home/End, type-ahead, item disabled tetap bisa difokus tapi tidak bisa dipilih, Escape dan pemilihan mengembalikan fokus ke tombol, Tab dan klik di luar menutup, `onSelect` dengan `preventDefault()` untuk tetap terbuka.
