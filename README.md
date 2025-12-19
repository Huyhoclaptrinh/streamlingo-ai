# StreamLingo AI

**Real-Time Client-Side Speech Translation**

StreamLingo AI is a privacy-focused web application that performs real-time speech transcription and translation entirely within your browser. By running optimized AI models locally via WebAssembly, it ensures your audio data never leaves your device, providing unlimited usage without server costs or latency after the initial load.

## 🚀 Features

*   **100% Client-Side Processing:** Powered by [Transformers.js](https://huggingface.co/docs/transformers.js), running Whisper and Opus-MT models directly in Chrome/Edge/Firefox.
*   **Smart Voice Detection:** Uses [Silero VAD](https://github.com/snakers4/silero-vad) (via `@ricky0123/vad-web`) to listen only when you speak, preventing hallucinations during silence.
*   **Multi-Language Support:** Bidirectional translation between:
    *   English 🇺🇸
    *   Vietnamese 🇻🇳
    *   Chinese 🇨🇳
*   **Tab & System Audio:** Captures high-quality audio directly from browser tabs, meetings, or videos using the `getDisplayMedia` API.
*   **Reactive UI:** Real-time volume visualization and progressive model loading status.

## 🛠️ Installation & Setup

1.  **Clone the repository**
    ```bash
    git clone https://github.com/Huyhoclaptrinh/streamlingo-ai.git
    cd streamlingo-ai
    ```

2.  **Install dependencies**
    ```bash
    npm install
    ```

3.  **Start the development server**
    ```bash
    npm run dev
    ```

4.  **Open in Browser**
    Visit `http://localhost:5173` (or the URL shown in your terminal).

## 📖 How to Use

1.  **Initial Load:** When you first open the app, wait for the AI models (Whisper & Translation models) to download. This may take a moment (~150MB total), but they are cached for future use.
2.  **Select Languages:** Choose your **Source Language** (what is being spoken) and **Target Language** (what you want to read).
3.  **Start Capturing:**
    *   Click **"Start Capturing"**.
    *   A browser prompt will ask you to share a screen/tab.
    *   **IMPORTANT:** Select the **"Chrome Tab"** option and check the box **"Share tab audio"** (or "Share system audio" for entire screen) to capture audio from a video or meeting.
4.  **Speak or Play Audio:** The app will detect speech, transcribe it, and display the translation in real-time.

## 🔧 Tech Stack

*   **Frontend:** React 18, Vite
*   **AI/ML Runtime:** Transformers.js (ONNX Runtime Web)
*   **Models:**
    *   ASR: `Xenova/whisper-base`
    *   Translation: `Xenova/opus-mt-[lang]-[lang]`
*   **VAD:** `@ricky0123/vad-web` (Silero VAD)

## ⚠️ Notes

*   **First Run:** The first time you run the app, it will download the models from the Hugging Face Hub. A fast internet connection is recommended for the initial setup.
*   **Browser Compatibility:** Works best in Chromium-based browsers (Chrome, Edge, Brave) due to WebAssembly support.
