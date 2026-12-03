# Kulucka CRM Cloud (Supabase)

## Proje

- Project ref: `gengciozlkswnqpjobjt`
- URL: `https://gengciozlkswnqpjobjt.supabase.co`
- Region: `eu-central-1`

## İlk kurulum

1. Uygulamayı açın.
2. Kullanıcı adı ve şifrenizi yazın, **İlk yöneticiyi oluştur** düğmesine basın.
3. Aynı bilgilerle giriş yapın.
4. Ayarlar > Şube Yönetimi ile bayi ekleyin.
5. Kullanıcıları ilgili şubeye atayın.

## Ortam değişkenleri

`.env` (kök dizin):

```
VITE_SUPABASE_URL=https://gengciozlkswnqpjobjt.supabase.co
VITE_SUPABASE_ANON_KEY=...
```

## SQLite migrasyon

```
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... BRANCH_ID=... SQLITE_PATH=... npm run migrate:sqlite
```

## Edge functions

- `bootstrap-admin` — yalnızca profiles boşken ilk admin
- `admin-create-user` — yönetici yeni kullanıcı / şifre güncelleme
