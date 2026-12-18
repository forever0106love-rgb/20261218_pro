import { GestureDetector } from "./gestures.mjs";
import { EXPRESSION_LABELS, ExpressionDetector, loadExpressionModel } from "./expressions.mjs";

const MEDIAPIPE_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const MODES = {
    gesture: {
        name: "手勢",
        interval: 32,
        idleHint: "使用單手操作，以鏡像畫面中的方向為準。",
        activeHint: "張開手掌左右移動或翻面，也可短暫維持單指手勢。",
        load: loadTracker,
    },
    expression: {
        name: "表情",
        interval: 150,
        idleHint: "啟用攝影機後，讓臉部正對鏡頭。",
        activeHint: "讓臉部正對鏡頭，再選擇要偵測的表情。",
        load: loadExpressionModel,
    },
};
const GESTURE_LABELS = {
    previous: "手掌向左移",
    next: "手掌向右移",
    first: "食指",
    last: "小指",
    flip: "手心手背翻轉",
};
const get = (id) => document.getElementById(id);

const photos = JSON.parse(get("photo-data").textContent);
const featuredPhoto = get("featured-photo");
const photoButtons = [...document.querySelectorAll("[data-photo]")];
const controls = [...document.querySelectorAll("[data-action]")];
let photoIndex = 0;
let flipAnimation;

function showPhoto(index) {
    const nextIndex = Math.max(0, Math.min(index, photos.length - 1));
    if (nextIndex !== photoIndex) {
        flipAnimation?.cancel();
        featuredPhoto.classList.remove("is-flipped");
    }
    photoIndex = nextIndex;
    const photo = photos[photoIndex];
    if (featuredPhoto.getAttribute("src") !== photo.url) featuredPhoto.src = photo.url;
    featuredPhoto.alt = photo.alt;
    get("photo-title").textContent = photo.title;
    get("photo-location").textContent = photo.location;
    get("photo-counter").firstChild.textContent = `${String(photoIndex + 1).padStart(2, "0")} `;

    photoButtons.forEach((button, index) => {
        if (index === photoIndex) button.setAttribute("aria-current", "true");
        else button.removeAttribute("aria-current");
    });
    controls.forEach((button) => {
        const towardStart = button.dataset.action === "first" || button.dataset.action === "previous";
        button.disabled = towardStart ? photoIndex === 0 : photoIndex === photos.length - 1;
    });
}

function flipPhoto() {
    const from = getComputedStyle(featuredPhoto).transform;
    flipAnimation?.cancel();
    const flipped = featuredPhoto.classList.toggle("is-flipped");
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        flipAnimation = featuredPhoto.animate(
            [{ transform: from }, { transform: flipped ? "scaleX(-1)" : "scaleX(1)" }],
            { duration: 280, easing: "ease-in-out" },
        );
    }
}

function navigate(action) {
    const indices = {
        first: 0,
        previous: photoIndex - 1,
        next: photoIndex + 1,
        last: photos.length - 1,
    };
    if (indices[action] >= 0 && indices[action] < photos.length && indices[action] !== photoIndex) {
        showPhoto(indices[action]);
    }
}

controls.forEach((button) => button.addEventListener("click", () => navigate(button.dataset.action)));
photoButtons.forEach((button) => button.addEventListener("click", () => showPhoto(Number(button.dataset.photo))));
showPhoto(0);

const video = get("camera");
const canvas = get("detection-overlay");
const context = canvas.getContext("2d");
const toggle = get("camera-toggle");
const message = get("camera-message");
const expressionResult = get("expression-result");
const modeButtons = [...document.querySelectorAll("[data-mode]")];
const expressionButtons = [...document.querySelectorAll("[data-expression]")];
const modelPromises = new Map();
let currentSession = null;
let selectedMode = "gesture";
let selectedExpression = "all";
let highlightedGesture;

async function loadTracker() {
    const { FilesetResolver, HandLandmarker, DrawingUtils } = await import(`${MEDIAPIPE_URL}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${MEDIAPIPE_URL}/wasm`);
    const tracker = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL_URL },
        runningMode: "VIDEO",
        numHands: 1,
    });
    return { tracker, drawing: new DrawingUtils(context), connections: HandLandmarker.HAND_CONNECTIONS };
}

function setCameraStatus(state, label, text) {
    get("camera-status").dataset.state = state;
    get("camera-state").textContent = label;
    message.textContent = text;
}

function resetGestureFeedback() {
    highlightedGesture?.classList.remove("is-matched");
    highlightedGesture = null;
}

function setExpressionResult(text, matched = false) {
    if (expressionResult.textContent !== text) expressionResult.textContent = text;
    expressionResult.dataset.matched = String(matched);
}

function updateExpressionResult({ hasFace, expression }) {
    if (!hasFace) {
        setExpressionResult("未偵測到臉部");
        return;
    }

    if (expression && (selectedExpression === "all" || selectedExpression === expression)) {
        setExpressionResult(EXPRESSION_LABELS[expression], true);
    } else if (selectedExpression === "all") {
        setExpressionResult("未辨識到開心、難過或生氣");
    } else {
        setExpressionResult(`未偵測到${EXPRESSION_LABELS[selectedExpression]}`);
    }
}

function stopDetection(session) {
    const run = session.run;
    if (!run) return;
    session.run = null;
    cancelAnimationFrame(run.frame);
    clearTimeout(run.feedback);
    context.clearRect(0, 0, canvas.width, canvas.height);
    resetGestureFeedback();
}

function stopCamera(state = "idle", label = "未啟用", text = MODES[selectedMode].idleHint) {
    const session = currentSession;
    currentSession = null;
    if (session) {
        stopDetection(session);
        session.stream?.getTracks().forEach((track) => track.stop());
    }
    video.srcObject = null;
    get("camera-view").classList.remove("is-active");
    get("camera-placeholder").hidden = false;
    toggle.dataset.running = "false";
    get("camera-toggle-label").textContent = "啟用攝影機";
    setExpressionResult("啟用攝影機後顯示結果");
    setCameraStatus(state, label, text);
}

function cameraError(error) {
    switch (error.name) {
        case "NotAllowedError":
        case "SecurityError":
            return "請在瀏覽器的網站權限中允許攝影機，再試一次。";
        case "NotFoundError":
            return "找不到攝影機。請確認裝置已連接。";
        case "NotReadableError":
            return "無法讀取攝影機。請關閉其他正在使用攝影機的程式，再試一次。";
        default:
            return "攝影機啟動失敗。請確認設備連線和權限後再試一次。";
    }
}

async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
        stopCamera("error", "無法啟用", "請使用支援攝影機的瀏覽器，並透過 HTTPS 或 localhost 開啟相簿。");
        return;
    }

    const session = { ready: false, run: null };
    currentSession = session;
    toggle.dataset.running = "true";
    get("camera-toggle-label").textContent = "取消啟用";
    setCameraStatus("loading", "連線中", "請允許瀏覽器存取攝影機。");

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (currentSession !== session) {
            stream.getTracks().forEach((track) => track.stop());
            return;
        }
        session.stream = stream;
        stream.getVideoTracks()[0].addEventListener("ended", () => {
            if (session === currentSession) stopCamera("error", "已中斷", "攝影機連線已中斷。請確認裝置後重新啟用。");
        });
        video.srcObject = stream;
        await video.play();
    } catch (error) {
        if (currentSession === session) stopCamera("error", "無法啟用", cameraError(error));
        return;
    }

    if (currentSession !== session) return;
    session.ready = true;
    get("camera-view").classList.add("is-active");
    get("camera-placeholder").hidden = true;
    get("camera-toggle-label").textContent = "關閉攝影機";
    await startDetection(session);
}

function isCurrentRun(session, run) {
    return currentSession === session && session.run === run;
}

function detectionError(session, run, label, error) {
    console.error(label, error);
    stopDetection(session);
    setCameraStatus("error", label, "請確認網路連線後，再按一次偵測模式重試。");
    if (run.mode === "expression") setExpressionResult(label);
}

async function startDetection(session) {
    stopDetection(session);
    const mode = selectedMode;
    const settings = MODES[mode];
    const run = { mode, settings, lastVideoTime: -1, lastFrameTime: -Infinity };
    session.run = run;
    setCameraStatus("loading", "載入中", `正在載入${settings.name}辨識模型。`);
    if (mode === "expression") setExpressionResult("正在載入表情辨識模型");

    try {
        if (!modelPromises.has(mode)) {
            modelPromises.set(mode, settings.load().catch((error) => {
                modelPromises.delete(mode);
                throw error;
            }));
        }
        run.model = await modelPromises.get(mode);
        if (!isCurrentRun(session, run)) return;

        if (mode === "gesture") run.detector = new GestureDetector();
        else {
            run.detector = new ExpressionDetector();
            setExpressionResult("等待偵測臉部");
        }
        setCameraStatus("active", "辨識中", settings.activeHint);
        run.frame = requestAnimationFrame((time) => scanFrame(session, run, time));
    } catch (error) {
        if (isCurrentRun(session, run)) detectionError(session, run, "模型載入失敗", error);
    }
}

function clearOverlay() {
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
}

function scanGesture(run, time) {
    const { tracker, drawing, connections } = run.model;
    const results = tracker.detectForVideo(video, time);
    const landmarks = results.landmarks[0];

    clearOverlay();
    if (landmarks) {
        drawing.drawConnectors(landmarks, connections, { color: "#d5f680", lineWidth: 2 });
        drawing.drawLandmarks(landmarks, { color: "#f2f3ec", fillColor: "#adc269", radius: 2, lineWidth: 1 });
    }

    const action = run.detector.update(landmarks, results.worldLandmarks[0], time);
    if (!action) return;

    if (action === "flip") flipPhoto();
    else navigate(action);
    clearTimeout(run.feedback);
    resetGestureFeedback();
    highlightedGesture = document.querySelector(`[data-gesture="${action}"]`);
    highlightedGesture.classList.add("is-matched");
    message.textContent = `已辨識：${GESTURE_LABELS[action]}`;
    run.feedback = setTimeout(() => {
        resetGestureFeedback();
        message.textContent = run.settings.activeHint;
    }, 1400);
}

function showFace(run, result, time) {
    clearOverlay();
    if (result) {
        const { x, y, width, height } = result.detection.box;
        context.strokeStyle = "#d5f680";
        context.lineWidth = 2;
        context.strokeRect(x, y, width, height);
    }
    run.lastExpression = { hasFace: Boolean(result), expression: run.detector.update(result, time) };
    updateExpressionResult(run.lastExpression);
}

async function scanFrame(session, run, time) {
    if (!isCurrentRun(session, run)) return;

    try {
        if (video.readyState >= 2 && video.currentTime !== run.lastVideoTime && time - run.lastFrameTime >= run.settings.interval) {
            run.lastVideoTime = video.currentTime;
            run.lastFrameTime = time;
            if (run.mode === "gesture") {
                scanGesture(run, time);
            } else {
                const result = await run.model(video);
                if (!isCurrentRun(session, run)) return;
                showFace(run, result, time);
            }
        }
    } catch (error) {
        if (isCurrentRun(session, run)) detectionError(session, run, "辨識中斷", error);
        return;
    }
    run.frame = requestAnimationFrame((nextTime) => scanFrame(session, run, nextTime));
}

modeButtons.forEach((button) => button.addEventListener("click", () => {
    const mode = button.dataset.mode;
    const changed = mode !== selectedMode;
    selectedMode = mode;
    modeButtons.forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
    get("gesture-guide").hidden = mode !== "gesture";
    get("expression-panel").hidden = mode !== "expression";

    if (currentSession?.ready && (changed || !currentSession.run)) {
        void startDetection(currentSession);
    } else if (!currentSession && changed) {
        setCameraStatus("idle", "未啟用", MODES[mode].idleHint);
    }
}));

expressionButtons.forEach((button) => button.addEventListener("click", () => {
    selectedExpression = button.dataset.expression;
    expressionButtons.forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
    const run = currentSession?.run;
    if (run?.mode === "expression" && run.lastExpression !== undefined) updateExpressionResult(run.lastExpression);
}));

toggle.addEventListener("click", () => {
    if (currentSession) stopCamera();
    else void startCamera();
});
window.addEventListener("pagehide", () => stopCamera());
