# Підключення входу через Google і відгуків (Firebase)

Поки ключі Firebase не додано, сайт працює в **демо-режимі**: вхід, профіль і відгуки
зберігаються лише в браузері відвідувача (localStorage) і ніхто інший їх не бачить.
Щоб гості могли входити через свій Google-акаунт, а відгуки бачили всі, виконайте кроки нижче.
Це безкоштовно (тарифу Spark вистачить невеликому кафе з запасом).

---

## 1. Створіть проєкт Firebase

1. Відкрийте <https://console.firebase.google.com> і увійдіть Google-акаунтом кафе.
2. Натисніть **Add project / Створити проєкт**, назвіть його, наприклад, `shelest-cafe`.
3. Google Analytics можна вимкнути — для сайту він не потрібен.
4. Дочекайтеся створення та натисніть **Continue**.

## 2. Додайте вебзастосунок

1. На головній сторінці проєкту натисніть іконку **`</>` (Web)**.
2. Введіть назву (наприклад, `shelest-site`). Галочку *Firebase Hosting* можна не ставити.
3. Натисніть **Register app**. З'явиться блок коду з об'єктом `firebaseConfig`, приблизно такий:

   ```js
   const firebaseConfig = {
     apiKey: "AIza...",
     authDomain: "shelest-cafe.firebaseapp.com",
     projectId: "shelest-cafe",
     storageBucket: "shelest-cafe.appspot.com",
     messagingSenderId: "1234567890",
     appId: "1:1234567890:web:abc123"
   };
   ```

   Пізніше його можна знайти тут: **⚙ Project settings → General → Your apps → Web app → SDK setup and configuration → Config**.

## 3. Вставте конфіг у `js/config.js`

Відкрийте файл `js/config.js` і замініть `firebase: null` на скопійований об'єкт:

```js
window.SHELEST_CONFIG = {
  firebase: {
    apiKey: "AIza...",
    authDomain: "shelest-cafe.firebaseapp.com",
    projectId: "shelest-cafe",
    storageBucket: "shelest-cafe.appspot.com",
    messagingSenderId: "1234567890",
    appId: "1:1234567890:web:abc123"
  },
  googleReviewsUrl: 'https://g.page/r/CUnqNq1b3CpaEAI/review'
};
```

> Ключ `apiKey` у вебзастосунках Firebase не є секретним — він лише ідентифікує проєкт.
> Дані захищають правила безпеки (крок 6), тому його можна зберігати у коді сайту.

## 4. Увімкніть вхід через Google

1. У меню ліворуч: **Build → Authentication → Get started**.
2. Вкладка **Sign-in method → Add new provider → Google**.
3. Перемкніть **Enable**, оберіть *Project support email* (пошту кафе) і натисніть **Save**.
4. Бажано: **Project settings → General → Public-facing name** — вкажіть `Shelest`,
   саме цю назву гість побачить у вікні входу Google.

## 5. Додайте домен сайту до дозволених

1. **Authentication → Settings → Authorized domains → Add domain**.
2. Додайте домен, на якому працює сайт, наприклад `shelest.com.ua` і `www.shelest.com.ua`
   (або `назва.github.io`, `назва.netlify.app` тощо — залежно від хостингу).
3. `localhost` уже є у списку за замовчуванням — це для перевірки на своєму комп'ютері.

> Вхід не працює, якщо відкрити `index.html` просто подвійним кліком (адреса `file://...`).
> Сайт має бути відкритий через `http://localhost` або ваш домен.

## 6. Створіть базу Firestore і вставте правила безпеки

1. **Build → Firestore Database → Create database**.
2. Оберіть розташування, наприклад `eur3 (europe-west)`, і режим **Production mode**.
3. Відкрийте вкладку **Rules**, замініть увесь текст на наведений нижче та натисніть **Publish**:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Профіль гостя: читати й змінювати може лише сам власник
    match /profiles/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }

    // Відгуки: читати можуть усі, писати — лише автор (1 відгук на гостя, id = uid)
    match /reviews/{reviewId} {

      function isValidReview(d) {
        return d.keys().hasOnly(['uid', 'name', 'avatar', 'rating', 'text', 'createdAt', 'updatedAt'])
          && d.uid == request.auth.uid
          && d.rating is int && d.rating >= 1 && d.rating <= 5
          && d.text is string && d.text.size() >= 10 && d.text.size() <= 600
          && d.name is string && d.name.size() >= 1 && d.name.size() <= 80
          && (!('avatar' in d) || (d.avatar is string && d.avatar.size() <= 400000));
      }

      allow read: if true;

      allow create: if request.auth != null
        && reviewId == request.auth.uid
        && request.resource.data.uid == request.auth.uid
        && isValidReview(request.resource.data)
        && request.resource.data.createdAt == request.time;

      allow update: if request.auth != null
        && resource.data.uid == request.auth.uid
        && isValidReview(request.resource.data)
        && request.resource.data.createdAt == resource.data.createdAt;

      allow delete: if request.auth != null
        && resource.data.uid == request.auth.uid;
    }
  }
}
```

Що роблять ці правила:

| Колекція | Читання | Запис |
|---|---|---|
| `profiles/{uid}` | лише власник | лише власник |
| `reviews/{uid}` | усі відвідувачі | створити — увійшовши, лише від свого імені, оцінка 1–5, текст 10–600 символів; змінити чи видалити — лише свій відгук |

## 7. Перевірте

1. Оновіть сайт (Ctrl+F5).
2. Натисніть **«Увійти»** у шапці — має відкритися вікно Google.
3. Після входу клікніть на свою аватарку → заповніть телефон, адресу, змініть фото → **«Зберегти»**.
4. У розділі відгуків натисніть **«Залишити відгук»**, поставте оцінку й надішліть.
5. У Firebase Console → Firestore мають з'явитися колекції `profiles` і `reviews`.

---

## Корисно знати

- **Фото профілю** зменшується прямо в браузері до 256×256 px (JPEG, ~20–40 КБ) і зберігається
  як невеликий data URL просто в документі Firestore. Тому **Firebase Storage не потрібен**
  і його не треба вмикати.
- При першому вході ім'я та фото підтягуються з Google-акаунта; гість може змінити їх у профілі.
- Модерація: небажаний відгук можна видалити вручну в **Firestore Database → reviews → документ → Delete**.
- Демо-дані, що гості встигли створити до підключення Firebase, залишаються лише в їхніх браузерах
  і на сайт не переносяться.
- Посилання «Відгуки в Google» налаштовується в `js/config.js` → `googleReviewsUrl`.

### Якщо щось не працює

| Повідомлення / симптом | Причина та рішення |
|---|---|
| «Цей домен ще не додано…» | Додайте домен у **Authentication → Settings → Authorized domains** (крок 5). |
| «Вхід через Google ще не ввімкнено…» | Увімкніть провайдера Google (крок 4). |
| «Не вдалося завантажити відгуки…» | Не створено Firestore або не опубліковано правила (крок 6). |
| Вікно входу не відкривається | Браузер блокує спливаючі вікна — сайт автоматично перейде на вхід із переадресацією. |
| Нічого не змінилося | Перевірте, що в `js/config.js` немає синтаксичних помилок (коми, лапки), і оновіть сторінку з Ctrl+F5. |
