import { useState, useRef, useEffect } from 'react';
import { pipeline, env } from '@xenova/transformers';
import { MicVAD } from "@ricky0123/vad-web";
import './App.css';

// Skip local model checks to fetch from Hugging Face Hub (CDN)
env.allowLocalModels = false;
env.useBrowserCache = true;

// Web Audio API configuration
const TARGET_SAMPLE_RATE = 16000;

// Language mapping
const WHISPER_LANGS = {
  'English': 'english',
  'Vietnamese': 'vietnamese',
  'Chinese': 'chinese',
};

const OPUS_MT_MODELS = {
  'en-vi': 'Xenova/opus-mt-en-vi', // English to Vietnamese
  'vi-en': 'Xenova/opus-mt-vi-en', // Vietnamese to English
  'en-zh': 'Xenova/opus-mt-en-zh', // English to Chinese
  'zh-en': 'Xenova/opus-mt-zh-en', // Chinese to English
};

function App() {
  const [isCapturing, setIsCapturing] = useState(false);
  const [sourceLang, setSourceLang] = useState('English');
  const [targetLang, setTargetLang] = useState('Vietnamese');
  const [transcribedText, setTranscribedText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [status, setStatus] = useState('Idle');
  const [progress, setProgress] = useState('');
  const [volume, setVolume] = useState(0);
  const [debugLog, setDebugLog] = useState([]); // New debug log state

  const streamRef = useRef(null);
  const audioContextRef = useRef(null);
  const scriptProcessorRef = useRef(null);
  const audioBuffer = useRef([]);
  const transcriber = useRef(null);
  const translatorModels = useRef({}); 
  const vad = useRef(null);
  const isProcessing = useRef(false);

  const addLog = (msg) => {
    console.log(`[StreamLingo] ${msg}`);
    setDebugLog(prev => [...prev.slice(-4), msg]); // Keep last 5 logs
  };

  // Initialize Local Models
  useEffect(() => {
    const loadModels = async () => {
      setStatus('Loading AI models... (Initial setup takes time)');
      addLog("Starting model load sequence...");
      try {
        // 1. Whisper (ASR)
        addLog("Init Whisper (Base) download...");
        setProgress('Downloading Whisper Base (~70MB)...');
        transcriber.current = await pipeline('automatic-speech-recognition', 'Xenova/whisper-base', {
          quantized: true,
          progress_callback: (data) => {
             if (data.status === 'progress') setProgress(`DL Whisper: ${Math.round(data.progress)}%`);
             if (data.status === 'done') addLog("Whisper Base downloaded.");
          }
        });
        addLog("Whisper Base loaded successfully.");

        // 2. Load Opus-MT Translators
        addLog("Initializing Translation models...");
        const newTranslatorModels = {};
        for (const [key, modelName] of Object.entries(OPUS_MT_MODELS)) {
            setProgress(`Downloading Translator ${key.toUpperCase()} (~60MB)...`);
            addLog(`Loading ${modelName}...`);
            newTranslatorModels[key] = await pipeline('translation', modelName, {
                quantized: true,
                progress_callback: (data) => {
                    if (data.status === 'progress') setProgress(`DL ${key.toUpperCase()}: ${Math.round(data.progress)}%`);
                    if (data.status === 'done') addLog(`${key.toUpperCase()} downloaded.`);
                }
            });
            addLog(`${key.toUpperCase()} loaded successfully.`);
        }
        translatorModels.current = newTranslatorModels;
        
        setStatus('Ready. Click Start.');
        setProgress('');
      } catch (err) {
        console.error("Error loading models:", err);
        addLog(`CRITICAL ERROR: ${err.message}`);
        setStatus(`Error loading models: ${err.message || err}`);
        setProgress('');
      }
    };
    loadModels();
  }, []);

  const handleStartStop = async () => {
    if (isCapturing) {
      // Stop
      setStatus('Stopping...');
      if (vad.current) {
          vad.current.pause();
      }
      // Stop media tracks
      if (streamRef.current) streamRef.current.getTracks().forEach(track => track.stop());
      if (audioContextRef.current) await audioContextRef.current.close();
      if (scriptProcessorRef.current) scriptProcessorRef.current.disconnect();

      setIsCapturing(false);
      setVolume(0);
      setStatus('Idle');
    } else {
      // Start
      if (!transcriber.current || Object.keys(translatorModels.current).length !== Object.keys(OPUS_MT_MODELS).length) {
        alert("Models are still loading. Please wait.");
        return;
      }

      try {
        setStatus('Requesting permission...');
        // We need to request the stream first to pass to VAD
        const stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
        });

        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length === 0) {
            alert("No audio track found. Share a TAB with 'Share tab audio'.");
            return;
        }
        streamRef.current = stream;

        setStatus('Initializing VAD...');
        
        // Initialize VAD with the stream
        // Explicitly point to local files in /public to avoid CDN/404 errors
        vad.current = await MicVAD.new({
            stream: stream,
            workletURL: "/vad.worklet.bundle.min.js",
            modelURL: "/silero_vad.onnx",
            positiveSpeechThreshold: 0.8,
            minSpeechFrames: 5, 
            preSpeechPadFrames: 5,
            onSpeechStart: () => {
                setStatus('Listening (Speech detected)...');
                setVolume(80); 
            },
            onSpeechEnd: (audio) => {
                setStatus('Processing speech segment...');
                setVolume(0);
                processAudioChunk(audio);
            },
            onVADMisfire: () => {
                setStatus('Listening...');
                setVolume(0);
            }
        });

        vad.current.start();
        setIsCapturing(true);
        setStatus('Listening...');
        
        // Handle stream stop from browser UI
        stream.getVideoTracks()[0].onended = () => handleStartStop();

        // AudioContext for Volume Visualization ONLY
        const context = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: TARGET_SAMPLE_RATE });
        audioContextRef.current = context;
        const source = context.createMediaStreamSource(stream);
        const processor = context.createScriptProcessor(4096, 1, 1);
        scriptProcessorRef.current = processor;

        processor.onaudioprocess = (e) => {
          const inputData = e.inputBuffer.getChannelData(0);
          // Calculate volume for UI
          let sum = 0;
          for (let i = 0; i < inputData.length; i++) sum += inputData[i] * inputData[i];
          const rms = Math.sqrt(sum / inputData.length);
          setVolume(Math.min(100, Math.round(rms * 1000)));
          // NO processing here. VAD handles the logic.
        };

        source.connect(processor);
        processor.connect(context.destination);

      } catch (err) {
        console.error("Error starting VAD:", err);
        addLog(`VAD Error: ${err.message}`);
        setStatus('Error starting capture');
        setIsCapturing(false);
      }
    }
  };

  const processAudioChunk = async (audioData) => {
    if (isProcessing.current) return;
    isProcessing.current = true;
    
    // Legacy VAD removed. We trust @ricky0123/vad-web now.

    setStatus('Processing...');

    try {
        // --- ALWAYS 2 Steps to show Original Text ---
        
        // 1. Transcribe (Source Audio -> Source Text)
        // Removed chunk_length_s to fix hallucinations on short audio
        const output = await transcriber.current(audioData, {
            language: WHISPER_LANGS[sourceLang],
            task: 'transcribe',
            condition_on_previous_text: false, // Prevent loops
            temperature: 0.2,
        });

        let sourceText = output.text.trim();
        
        // Aggressive Anti-Hallucination Filter
        // Remove repeated words/phrases (e.g. "Sao, Sao, Sao")
        sourceText = sourceText.replace(/(\b\S+\b)(?:,?\s+\1){2,}/gi, "").trim();

        addLog(`Transcribed: "${sourceText}"`); 

        if (sourceText.length > 1) { 
            setTranscribedText(prev => prev + ' ' + sourceText);
            setStatus('Translating...');

            let translated = '';
            // 2. Translate (Source Text -> Target Text) using appropriate Opus-MT model
            if (sourceLang === targetLang) {
                translated = sourceText; 
            } else if (sourceLang === 'English' && targetLang === 'Vietnamese') {
                const translation = await translatorModels.current['en-vi'](sourceText);
                translated = translation[0].translation_text;
            } else if (sourceLang === 'Vietnamese' && targetLang === 'English') {
                const translation = await translatorModels.current['vi-en'](sourceText);
                translated = translation[0].translation_text;
            } else if (sourceLang === 'English' && targetLang === 'Chinese') {
                const translation = await translatorModels.current['en-zh'](sourceText);
                translated = translation[0].translation_text;
            } else if (sourceLang === 'Chinese' && targetLang === 'English') {
                const translation = await translatorModels.current['zh-en'](sourceText);
                translated = translation[0].translation_text;
            } else {
                translated = `(Translation not available for ${sourceLang} -> ${targetLang})`;
            }
            
            setTranslatedText(prev => prev + ' ' + translated);
        }
    } catch (err) {
        console.error("Processing error:", err);
        addLog(`Processing Error: ${err.message}`);
    } finally {
        isProcessing.current = false;
        if (isCapturing) setStatus('Listening...');
    }
  };

  return (
    <div className="App">
      <header className="App-header">
        <h1>StreamLingo AI (Local VAD)</h1>
        <p>Private & Unlimited. Smart Speech Detection.</p>
        <p className="status">Status: {status} {progress && `(${progress})`}</p>
        
        {/* Volume Meter (Simplified for VAD) */}
        {isCapturing && (
            <div className="volume-container">
                <span>Listening: </span>
                <div className="volume-bar-bg">
                    <div className="volume-bar-fill" style={{ width: `${volume}%`, backgroundColor: volume > 5 ? '#4caf50' : '#555' }}></div>
                </div>
            </div>
        )}
      </header>
      
      <div className="controls">
        <div className="language-selects">
          <select value={sourceLang} onChange={(e) => setSourceLang(e.target.value)} disabled={isCapturing}>
            <option value="English">English</option>
            <option value="Vietnamese">Vietnamese</option>
            <option value="Chinese">Chinese</option>
          </select>
          <span>to</span>
          <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)} disabled={isCapturing}>
            <option value="Vietnamese">Vietnamese</option>
            <option value="English">English</option>
            <option value="Chinese">Chinese</option>
          </select>
        </div>
        <button onClick={handleStartStop} className={isCapturing ? 'recording' : ''} disabled={!!progress}>
          {isCapturing ? 'Stop Capturing' : 'Start Capturing'}
        </button>
      </div>
      <div className="text-display">
        <div className="text-box">
          <h2>Original ({sourceLang})</h2>
          <p>{transcribedText || "Audio will appear here..."}</p>
        </div>
        <div className="text-box">
          <h2>Translation ({targetLang})</h2>
          <p>{translatedText || "..."}</p>
        </div>
      </div>
      
      {/* Debug Log Area */}
      <div className="debug-log" style={{ padding: '10px', fontSize: '0.8rem', color: '#666', marginTop: '20px', borderTop: '1px solid #333' }}>
        <strong>Debug Log:</strong>
        {debugLog.map((log, i) => <div key={i}>{log}</div>)}
      </div>
    </div>
  );
}

export default App;