import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyB2FWOIxLQerC9IuIo16xvS5hVPsGY-s6Q",
    authDomain: "fx-ftth-mapper.firebaseapp.com",
    projectId: "fx-ftth-mapper",
    storageBucket: "fx-ftth-mapper.firebasestorage.app",
    messagingSenderId: "792640460900",
    appId: "1:792640460900:web:e7eb4ebf0f72eabc6ba771",
    measurementId: "G-SDPEEH66J4"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);