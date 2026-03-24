
import { initializeApp } from "firebase/app";
import {getAuth, GoogleAuthProvider} from "firebase/auth"
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_APIKEY,
  authDomain: "fir-a116f.firebaseapp.com",
  projectId: "fir-a116f",
  storageBucket: "fir-a116f.firebasestorage.app",
  messagingSenderId: "418115762465",
  appId: "1:418115762465:web:ed79a47d46e594e195e660"
};

const app = initializeApp(firebaseConfig);

const auth = getAuth(app);

const provider = new GoogleAuthProvider()

export {auth , provider}