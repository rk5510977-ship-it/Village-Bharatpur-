# BHARATPUR VILLAGE — Digital Village Portal

Responsive static frontend hosted on Netlify, with Firebase Authentication, Firestore, Storage, and Cloud Functions.

## Project structure

- `index.html`, `styles.css`, `app.js`: website frontend
- `assets/location-card.png`: village location graphic
- `firebase-config.js`: Firebase web app settings (replace placeholders)
- `firestore.rules`, `storage.rules`: Firebase security rules
- `firebase.json`: Firebase CLI deployment configuration
- `functions/`: Cloud Functions source and dependencies
- `netlify.toml`: Netlify publish configuration

## Before deployment

1. Create a Firebase project and register a Web App.
2. Replace every `REPLACE_ME` value in `firebase-config.js` with the Web App config from Firebase Console → Project settings → Your apps.
3. In Firebase Authentication, enable **Anonymous** and **Google** sign-in. Add your Netlify domain to Authorized domains.
4. Create a Firestore database and enable Firebase Storage.
5. Install Firebase CLI (`npm install -g firebase-tools`) and sign in (`firebase login`).
6. From this project directory, select your Firebase project (`firebase use --add`).
7. Deploy rules and functions: `firebase deploy --only firestore:rules,storage,functions`.
8. Deploy the project root to Netlify. The publish directory is `.`.

## Important notes

- The website cannot save registrations or complaints until Firebase setup and deployment are complete.
- Cloud Functions deployment may require the Blaze (pay-as-you-go) Firebase plan and billing setup. Review expected costs and set budget alerts before enabling it.
- Restrict the Firebase API key to the required Firebase APIs and your website domains in Google Cloud Console. Firebase web config is not a server secret, but security must be enforced by Firebase Rules.
- The `functions/` directory is deployed separately by Firebase CLI; Netlify only serves the frontend.
- Update the Google Maps destination in `index.html` if the village map link changes.
