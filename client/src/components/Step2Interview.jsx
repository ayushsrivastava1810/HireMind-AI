import React from 'react'
import maleVideo from "../assets/videos/male-ai.mp4"
import femaleVideo from "../assets/videos/female-ai.mp4"
import Timer from './Timer'
import { motion, AnimatePresence } from "motion/react"
import { FaMicrophone, FaMicrophoneSlash } from "react-icons/fa";
import { useState, useRef, useEffect, useCallback } from 'react'
import axios from "axios"
import { ServerUrl } from '../App'
import { BsArrowRight } from 'react-icons/bs'

function Step2Interview({ interviewData, onFinish }) {
  const { interviewId, questions } = interviewData;
  const userName = interviewData?.userName || "User";

  const [hasStarted, setHasStarted] = useState(false);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isAIPlaying, setIsAIPlaying] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState("");
  const [timeLeft, setTimeLeft] = useState(null);
  const [selectedVoice, setSelectedVoice] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [voiceGender, setVoiceGender] = useState("female");
  const [subtitle, setSubtitle] = useState("");
  const [isIntroPhase, setIsIntroPhase] = useState(true);

  const videoRef = useRef(null);
  const recognitionRef = useRef(null);
  const isMicOnRef = useRef(true);
  const isAIPlayingRef = useRef(false);
  const selectedVoiceRef = useRef(null);
  const introRanRef = useRef(false);
  // FIX 4: Track whether recognition is actively running
  const isRecognitionRunningRef = useRef(false);
  // FIX 2: Ref for the TTS Chrome keep-alive polling interval
  const ttsKeepAliveRef = useRef(null);
  // FIX 5: Ref to prevent double auto-submit
  const autoSubmitFiredRef = useRef(false);

  const currentQuestion = questions[currentIndex];
  const videoSource = voiceGender === "male" ? maleVideo : femaleVideo;

  /* ── Sync refs ──────────────────────────────────────────────── */
  useEffect(() => { isMicOnRef.current = isMicOn; }, [isMicOn]);
  useEffect(() => { isAIPlayingRef.current = isAIPlaying; }, [isAIPlaying]);
  useEffect(() => { selectedVoiceRef.current = selectedVoice; }, [selectedVoice]);

  /* ── Load voices ────────────────────────────────────────────── */
  useEffect(() => {
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length === 0) { setTimeout(loadVoices, 200); return; }

      const femaleVoice = voices.find(v =>
        v.name.toLowerCase().includes("zira") ||
        v.name.toLowerCase().includes("samantha") ||
        v.name.toLowerCase().includes("female")
      );
      if (femaleVoice) {
        setSelectedVoice(femaleVoice);
        selectedVoiceRef.current = femaleVoice;
        setVoiceGender("female");
        return;
      }

      const maleVoice = voices.find(v =>
        v.name.toLowerCase().includes("david") ||
        v.name.toLowerCase().includes("mark") ||
        v.name.toLowerCase().includes("male")
      );
      if (maleVoice) {
        setSelectedVoice(maleVoice);
        selectedVoiceRef.current = maleVoice;
        setVoiceGender("male");
        return;
      }

      setSelectedVoice(voices[0]);
      selectedVoiceRef.current = voices[0];
      setVoiceGender("female");
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }, []);

  /* ── Setup Speech Recognition ───────────────────────────────── */
  useEffect(() => {
    const SpeechRecognition = window.webkitSpeechRecognition || window.SpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      const transcript = event.results[event.results.length - 1][0].transcript;
      setAnswer((prev) => prev + " " + transcript);
    };

    recognition.onerror = (e) => {
      // FIX 4: Mark as stopped on error so startMic can restart it
      isRecognitionRunningRef.current = false;
      if (e.error !== 'no-speech') console.warn("Speech recognition error:", e.error);
    };

    // FIX 4: Track when recognition ends so we know it's safe to restart
    recognition.onend = () => {
      isRecognitionRunningRef.current = false;
      // Auto-restart if mic is on and AI is not playing
      if (isMicOnRef.current && !isAIPlayingRef.current) {
        try {
          recognition.start();
          isRecognitionRunningRef.current = true;
        } catch { }
      }
    };

    recognitionRef.current = recognition;
  }, []);

  /* ── Mic helpers ────────────────────────────────────────────── */
  const startMic = () => {
    if (recognitionRef.current && !isAIPlayingRef.current && isMicOnRef.current) {
      // FIX 4: Only call .start() if not already running
      if (!isRecognitionRunningRef.current) {
        try {
          recognitionRef.current.start();
          isRecognitionRunningRef.current = true;
        } catch { }
      }
    }
  };

  const stopMic = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
        isRecognitionRunningRef.current = false;
      } catch { }
    }
  };

  const toggleMic = () => {
    const next = !isMicOnRef.current;
    isMicOnRef.current = next;
    setIsMicOn(next);
    if (next) { startMic(); } else { stopMic(); }
  };

  /* ── speakText ──────────────────────────────────────────────── */
  const speakText = (text) => {
    return new Promise((resolve) => {
      if (!window.speechSynthesis || !text) { resolve(); return; }

      window.speechSynthesis.cancel();

      // FIX 2: Clear any previous keep-alive interval
      if (ttsKeepAliveRef.current) {
        clearInterval(ttsKeepAliveRef.current);
        ttsKeepAliveRef.current = null;
      }

      const humanText = text.replace(/,/g, ", ").replace(/\./g, ". ");
      const utterance = new SpeechSynthesisUtterance(humanText);

      if (selectedVoiceRef.current) utterance.voice = selectedVoiceRef.current;
      utterance.rate = 0.92;
      utterance.pitch = 1.05;
      utterance.volume = 1;

      utterance.onstart = () => {
        setIsAIPlaying(true);
        isAIPlayingRef.current = true;
        stopMic();

        // FIX 3: Use a proper play promise to handle video autoplay
        if (videoRef.current) {
          videoRef.current.play().catch((err) => {
            console.warn("Video play failed:", err);
          });
        }
        setSubtitle(text);

        // FIX 2: Chrome bug — speechSynthesis pauses after ~15s, keep it alive
        ttsKeepAliveRef.current = setInterval(() => {
          if (window.speechSynthesis.speaking) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          }
        }, 10000);
      };

      const cleanup = (startMicAfter = false) => {
        // FIX 2: Stop keep-alive polling
        if (ttsKeepAliveRef.current) {
          clearInterval(ttsKeepAliveRef.current);
          ttsKeepAliveRef.current = null;
        }

        if (videoRef.current) {
          videoRef.current.pause();
          videoRef.current.currentTime = 0;
        }
        setIsAIPlaying(false);
        isAIPlayingRef.current = false;
        setTimeout(() => {
          setSubtitle("");
          if (startMicAfter && isMicOnRef.current) startMic();
          resolve();
        }, 300);
      };

      utterance.onend = () => cleanup(true);
      utterance.onerror = () => cleanup(false);

      window.speechSynthesis.speak(utterance);
    });
  };

  /* ── Handle "Start Interview" button click ──────────────────── */
  const handleStart = async () => {
    setHasStarted(true);

    // FIX 3: "Touch" the video inside the gesture so autoplay is unlocked
    if (videoRef.current) {
      videoRef.current.muted = true;
      videoRef.current.play().then(() => {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
      }).catch(() => {});
    }

    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      console.warn("Mic permission denied:", e);
    }

    await new Promise(r => setTimeout(r, 300));

    if (introRanRef.current) return;
    introRanRef.current = true;

    await speakText(`Hi ${userName}, it's great to meet you today. I hope you're feeling confident and ready.`);
    await speakText("I'll ask you a few questions. Just answer naturally, and take your time. Let's begin.");

    setIsIntroPhase(false);
    setTimeLeft(questions[0]?.timeLimit || 60);
    // FIX 5: Reset auto-submit guard for first question
    autoSubmitFiredRef.current = false;

    await new Promise(r => setTimeout(r, 600));
    await speakText(questions[0]?.question || "");

    if (isMicOnRef.current) startMic();
  };

  /* ── Speak subsequent questions when index changes ──────────── */
  useEffect(() => {
    if (!hasStarted || isIntroPhase || currentIndex === 0) return;

    const askQuestion = async () => {
      setTimeLeft(questions[currentIndex]?.timeLimit || 60);
      // FIX 5: Reset auto-submit guard on new question
      autoSubmitFiredRef.current = false;

      await new Promise(r => setTimeout(r, 600));

      if (currentIndex === questions.length - 1) {
        await speakText("Alright, this one might be a bit more challenging.");
      }

      await speakText(currentQuestion?.question || "");
      if (isMicOnRef.current) startMic();
    };

    askQuestion();
  }, [currentIndex]);

  /* ── Timer ──────────────────────────────────────────────────── */
  // FIX 1: Depend only on currentIndex (not isIntroPhase) to avoid restarting mid-countdown
  useEffect(() => {
    if (timeLeft === null) return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) { clearInterval(timer); return 0; }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [currentIndex]); // <-- FIX 1: was [isIntroPhase, currentIndex]

  /* ── Auto-submit when timer hits 0 ─────────────────────────── */
  // FIX 5: Use a ref guard to prevent double-submission
  useEffect(() => {
    if (timeLeft === 0 && !isSubmitting && !feedback && !isIntroPhase) {
      if (!autoSubmitFiredRef.current) {
        autoSubmitFiredRef.current = true;
        handleSubmitAnswer();
      }
    }
  }, [timeLeft]);

  /* ── Submit Answer ──────────────────────────────────────────── */
  // FIX 5: Wrapped in useCallback so it's stable across renders
  const handleSubmitAnswer = useCallback(async () => {
    if (isSubmitting) return;
    stopMic();
    setIsSubmitting(true);

    try {
      const result = await axios.post(
        ServerUrl + "/api/interview/submit-answer",
        {
          interviewId,
          questionIndex: currentIndex,
          answer,
          timeTaken: (currentQuestion?.timeLimit || 60) - (timeLeft || 0),
        },
        { withCredentials: true }
      );

      const feedbackText = result.data.feedback;
      setFeedback(feedbackText);
      setIsSubmitting(false);
      await speakText(feedbackText);
    } catch (error) {
      console.error(error);
      setIsSubmitting(false);
    }
  }, [isSubmitting, interviewId, currentIndex, answer, timeLeft, currentQuestion]);

  /* ── Next Question ──────────────────────────────────────────── */
  const handleNext = async () => {
    stopMic();
    window.speechSynthesis.cancel();
    setAnswer("");
    setFeedback("");
    setTimeLeft(null);

    if (currentIndex + 1 >= questions.length) {
      finishInterview();
      return;
    }

    await speakText("Alright, let's move to the next question.");
    setCurrentIndex((prev) => prev + 1);
  };

  /* ── Finish Interview ───────────────────────────────────────── */
  const finishInterview = async () => {
    stopMic();
    isMicOnRef.current = false;
    setIsMicOn(false);
    window.speechSynthesis.cancel();

    // FIX 2: Clear keep-alive on finish
    if (ttsKeepAliveRef.current) {
      clearInterval(ttsKeepAliveRef.current);
      ttsKeepAliveRef.current = null;
    }

    try {
      const result = await axios.post(
        ServerUrl + "/api/interview/finish",
        { interviewId },
        { withCredentials: true }
      );
      onFinish(result.data);
    } catch (error) {
      console.error(error);
    }
  };

  /* ── Cleanup on unmount ─────────────────────────────────────── */
  useEffect(() => {
    return () => {
      try { recognitionRef.current?.stop(); } catch { }
      window.speechSynthesis.cancel();
      // FIX 2: Also clear keep-alive on unmount
      if (ttsKeepAliveRef.current) clearInterval(ttsKeepAliveRef.current);
    };
  }, []);

  if (!questions || questions.length === 0) {
    return <div className="flex items-center justify-center min-h-screen text-gray-500">Loading Interview...</div>;
  }

  /* ── START SCREEN ───────────────────────────────────────────── */
  if (!hasStarted) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-teal-100 flex items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white rounded-3xl shadow-2xl border border-gray-200 p-10 max-w-md w-full text-center space-y-6"
        >
          <div className="flex justify-center">
            <div className="w-20 h-20 rounded-full bg-emerald-100 flex items-center justify-center">
              <FaMicrophone size={36} className="text-emerald-600" />
            </div>
          </div>

          <div>
            <h1 className="text-2xl font-bold text-gray-800 mb-2">Ready to Begin?</h1>
            <p className="text-gray-500 text-sm leading-relaxed">
              Hi <span className="font-semibold text-emerald-600">{userName}</span>! Your AI interviewer is ready.<br />
              Clicking start will enable your <strong>microphone</strong> and <strong>voice</strong>.
            </p>
          </div>

          {/* FIX 3: Preload video element hidden in start screen so it's ready */}
          <video
            src={femaleVideo}
            muted
            playsInline
            preload="auto"
            style={{ display: 'none' }}
          />

          <div className="bg-emerald-50 rounded-2xl p-4 text-left space-y-2">
            <p className="text-xs font-semibold text-emerald-700 uppercase tracking-wide">Interview Info</p>
            <div className="flex justify-between text-sm text-gray-600">
              <span>Total Questions</span>
              <span className="font-bold text-emerald-600">{questions.length}</span>
            </div>
            <div className="flex justify-between text-sm text-gray-600">
              <span>Time per Question</span>
              <span className="font-bold text-emerald-600">{questions[0]?.timeLimit || 60}s</span>
            </div>
          </div>

          <motion.button
            onClick={handleStart}
            whileTap={{ scale: 0.97 }}
            whileHover={{ scale: 1.02 }}
            className="w-full bg-gradient-to-r from-emerald-600 to-teal-500 text-white py-4 rounded-2xl font-semibold text-lg shadow-lg hover:opacity-90 transition"
          >
            Start Interview 🎙️
          </motion.button>

          <p className="text-xs text-gray-400">
            Your browser will ask for microphone permission. Please allow it.
          </p>
        </motion.div>
      </div>
    );
  }

  /* ── MAIN INTERVIEW UI ──────────────────────────────────────── */
  return (
    <div className='min-h-screen bg-gradient-to-br from-emerald-50 via-white to-teal-100 flex items-center justify-center p-4 sm:p-6'>
      <div className='w-full max-w-6xl min-h-[80vh] bg-white rounded-3xl shadow-2xl border border-gray-200 flex flex-col lg:flex-row overflow-hidden'>

        {/* ── Video / Status Panel ── */}
        <div className='w-full lg:w-[35%] bg-white flex flex-col items-center p-6 space-y-6 border-r border-gray-200'>
          <div className='w-full max-w-md rounded-2xl overflow-hidden shadow-xl'>
            <video
              src={videoSource}
              key={videoSource}
              ref={videoRef}
              muted
              loop
              playsInline
              preload="auto"
              className="w-full h-auto object-cover"
            />
          </div>

          <AnimatePresence>
            {subtitle && (
              <motion.div
                key="subtitle"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className='w-full max-w-md bg-gray-50 border border-gray-200 rounded-xl p-4 shadow-sm'
              >
                <p className='text-gray-700 text-sm font-medium text-center leading-relaxed'>{subtitle}</p>
              </motion.div>
            )}
          </AnimatePresence>

          <div className='w-full max-w-md bg-white border border-gray-200 rounded-2xl shadow-md p-6 space-y-5'>
            <div className='flex justify-between items-center'>
              <span className='text-sm text-gray-500'>Interview Status</span>
              {isAIPlaying && (
                <span className='text-sm font-semibold text-emerald-600 animate-pulse'>AI Speaking…</span>
              )}
              {!isAIPlaying && isMicOn && !isIntroPhase && (
                <span className='text-sm font-semibold text-blue-500'>🎙 Listening</span>
              )}
            </div>

            <div className="h-px bg-gray-200" />

            <div className='flex justify-center'>
              <Timer timeLeft={timeLeft ?? 0} totalTime={currentQuestion?.timeLimit} />
            </div>

            <div className="h-px bg-gray-200" />

            <div className='grid grid-cols-2 gap-6 text-center'>
              <div>
                <p className='text-2xl font-bold text-emerald-600'>{currentIndex + 1}</p>
                <p className='text-xs text-gray-400'>Current Question</p>
              </div>
              <div>
                <p className='text-2xl font-bold text-emerald-600'>{questions.length}</p>
                <p className='text-xs text-gray-400'>Total Questions</p>
              </div>
            </div>
          </div>
        </div>

        {/* ── Question / Answer Panel ── */}
        <div className='flex-1 flex flex-col p-4 sm:p-6 md:p-8'>
          <h2 className='text-xl sm:text-2xl font-bold text-emerald-600 mb-6'>AI Smart Interview</h2>

          {currentQuestion && (
            <div className='mb-6 bg-gray-50 p-4 sm:p-6 rounded-2xl border border-gray-200 shadow-sm'>
              <p className='text-xs sm:text-sm text-gray-400 mb-2'>
                Question {currentIndex + 1} of {questions.length}
              </p>
              <p className='text-base sm:text-lg font-semibold text-gray-800 leading-relaxed'>
                {currentQuestion.question}
              </p>
            </div>
          )}

          <textarea
            placeholder="Your answer will appear here as you speak, or type directly..."
            onChange={(e) => setAnswer(e.target.value)}
            value={answer}
            className="flex-1 bg-gray-100 p-4 sm:p-6 rounded-2xl resize-none outline-none border border-gray-200 focus:ring-2 focus:ring-emerald-500 transition text-gray-800 min-h-[160px]"
          />

          {!feedback ? (
            <div className='flex items-center gap-4 mt-6'>
              <motion.button
                onClick={toggleMic}
                whileTap={{ scale: 0.9 }}
                title={isMicOn ? "Mute mic" : "Unmute mic"}
                className={`w-12 h-12 sm:w-14 sm:h-14 flex items-center justify-center rounded-full shadow-lg transition-colors ${
                  isMicOn ? 'bg-black text-white' : 'bg-red-100 text-red-500 border-2 border-red-300'
                }`}
              >
                {isMicOn ? <FaMicrophone size={20} /> : <FaMicrophoneSlash size={20} />}
              </motion.button>

              <motion.button
                onClick={handleSubmitAnswer}
                disabled={isSubmitting || isAIPlaying}
                whileTap={{ scale: 0.95 }}
                className='flex-1 bg-gradient-to-r from-emerald-600 to-teal-500 text-white py-3 sm:py-4 rounded-2xl shadow-lg hover:opacity-90 transition font-semibold disabled:opacity-50 disabled:cursor-not-allowed'
              >
                {isSubmitting ? "Submitting…" : "Submit Answer"}
              </motion.button>
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className='mt-6 bg-emerald-50 border border-emerald-200 p-5 rounded-2xl shadow-sm'
            >
              <p className='text-emerald-700 font-medium mb-4'>{feedback}</p>

              <button
                onClick={handleNext}
                disabled={isAIPlaying}
                className='w-full bg-gradient-to-r from-emerald-600 to-teal-500 text-white py-3 rounded-xl shadow-md hover:opacity-90 transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed font-semibold'
              >
                {currentIndex + 1 >= questions.length ? "Finish Interview" : "Next Question"}
                <BsArrowRight size={18} />
              </button>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}

export default Step2Interview;