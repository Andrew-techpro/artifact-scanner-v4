require('dotenv').config();
const express = require('express');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { GoogleGenAI } = require('@google/genai');
const fs = require('fs');
const path = require('path');

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
const DATA_FILE = path.join(__dirname, 'data.json');

// --- SAFETY CHECK ---
if (!process.env.GEMINI_KEY) {
    console.error("❌ ERROR: GEMINI_KEY is missing from your .env file!");
    process.exit(1);
}

// 1. Cloudinary Config
cloudinary.config({
  cloud_name: process.env.CLOUD_NAME,
  api_key: process.env.CLOUD_KEY,
  api_secret: process.env.CLOUD_SECRET
});

// 2. Gemini Setup (Unified SDK 1.45.0 syntax)
const genAI = new GoogleGenAI(process.env.GEMINI_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

app.use(express.static('public'));
app.use(express.json());

// Helper: Data Storage
const getCollection = () => {
    if (!fs.existsSync(DATA_FILE)) return [];
    try {
        return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8') || "[]");
    } catch (e) { return []; }
};
const saveCollection = (data) => fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));

// Main Analyze Route
app.post('/analyze', upload.single('image'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).send("No image uploaded.");

        // A. Storage
        const cloudResult = await new Promise((resolve, reject) => {
            const stream = cloudinary.uploader.upload_stream({ folder: "artifacts" }, (err, res) => {
                if (res) resolve(res); else reject(err);
            });
            stream.end(req.file.buffer);
        });

        // B. AI Analysis
        const imagePart = {
            inlineData: {
                data: req.file.buffer.toString("base64"),
                mimeType: req.file.mimetype
            }
        };

        const result = await model.generateContent([
            "Identify this artifact and provide its history.",
            imagePart
        ]);
        
        const text = result.response.text();

        // C. Save to Collection
        const collection = getCollection();
        const newEntry = {
            id: Date.now().toString(),
            title: text.split('\n')[0].replace(/\*/g, '').substring(0, 40),
            description: text,
            imageUrl: cloudResult.secure_url
        };
        
        collection.unshift(newEntry);
        saveCollection(collection);

        res.redirect('/collection.html');
    } catch (error) {
        console.error("Deployment Error:", error);
        res.status(500).send("AI Error: " + error.message);
    }
});

app.get('/api/collection', (req, res) => res.json(getCollection()));

app.delete('/api/collection/:id', (req, res) => {
    let col = getCollection().filter(item => item.id !== req.params.id);
    saveCollection(col);
    res.json({ success: true });
});

app.listen(process.env.PORT || 3000, () => {
    console.log("✅ Server successfully started on http://localhost:3000");
});