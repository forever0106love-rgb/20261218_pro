const FACE_API_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15";
const MIN_EXPRESSION_SCORE = 0.55;
const MOUTH_CORNER_SLOPE = 0.045;
const BROW_DROP_RATIO = 0.12;
const BROW_CONTRACTION_RATIO = 0.9;
const LOW_BROW_RATIO = 0.26;
const SQUINT_RATIO = 0.19;
const CLOSED_EYE_RATIO = 0.06;
const ANGRY_HOLD_MS = 450;

export const EXPRESSION_LABELS = {
    happy: "開心",
    sad: "難過",
    angry: "生氣",
};

export async function loadExpressionModel() {
    const faceapi = await import(`${FACE_API_URL}/dist/face-api.esm.js`);
    await faceapi.tf.ready();
    const modelPath = `${FACE_API_URL}/model`;
    await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(modelPath),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(modelPath),
        faceapi.nets.faceExpressionNet.loadFromUri(modelPath),
    ]);

    const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 });
    return (input) => faceapi.detectSingleFace(input, options).withFaceLandmarks(true).withFaceExpressions();
}

function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function eyeOpening(points, start) {
    const width = distance(points[start], points[start + 3]);
    const height = distance(points[start + 1], points[start + 5]) + distance(points[start + 2], points[start + 4]);
    return width > 0 ? height / (2 * width) : Infinity;
}

function expressionFromLandmarks(points) {
    // The axis between eye centers lets us measure vertical changes even if the head tilts.
    const axisX = points[42].x + points[45].x - points[36].x - points[39].x;
    const axisY = points[42].y + points[45].y - points[36].y - points[39].y;
    const axisLength = Math.hypot(axisX, axisY);
    if (axisLength === 0) return null;
    const down = (index) => (
        axisX * (points[index].y - points[36].y) - axisY * (points[index].x - points[36].x)
    ) / axisLength;

    const mouthWidth = distance(points[48], points[54]);
    const lipCenter = (down(62) + down(66)) / 2;
    const leftCorner = down(48) - lipCenter;
    const rightCorner = down(54) - lipCenter;
    const mouthTolerance = mouthWidth * MOUTH_CORNER_SLOPE;
    if (mouthWidth > 0 && Math.min(leftCorner, rightCorner) > mouthTolerance) return "sad";

    const leftEyeWidth = distance(points[36], points[39]);
    const rightEyeWidth = distance(points[42], points[45]);
    const loweredInnerBrows = down(21) - down(19) > leftEyeWidth * BROW_DROP_RATIO &&
        down(22) - down(24) > rightEyeWidth * BROW_DROP_RATIO;
    const contractedBrows = distance(points[21], points[22]) < distance(points[39], points[42]) * BROW_CONTRACTION_RATIO;
    const browsCloseToEyes = down(39) - down(21) < leftEyeWidth * LOW_BROW_RATIO &&
        down(42) - down(22) < rightEyeWidth * LOW_BROW_RATIO;
    if (loweredInnerBrows && (contractedBrows || browsCloseToEyes)) return "angry";

    const leftOpening = eyeOpening(points, 36);
    const rightOpening = eyeOpening(points, 42);
    const squinting = Math.min(leftOpening, rightOpening) > CLOSED_EYE_RATIO &&
        Math.max(leftOpening, rightOpening) < SQUINT_RATIO;
    const smiling = Math.max(leftCorner, rightCorner) < -mouthTolerance;
    return squinting && !smiling ? "angry" : null;
}

function classifyExpression(result) {
    const landmarks = result?.landmarks?.positions;
    const expression = landmarks?.length === 68 ? expressionFromLandmarks(landmarks) : null;
    if (expression) return expression;

    const scores = result?.expressions;
    return scores?.happy >= MIN_EXPRESSION_SCORE && scores.happy === Math.max(...Object.values(scores))
        ? "happy"
        : null;
}

export class ExpressionDetector {
    angrySince = null;
    angryFrames = 0;
    lastFrameTime = -Infinity;

    update(result, time) {
        const expression = classifyExpression(result);
        if (expression !== "angry" || time - this.lastFrameTime > ANGRY_HOLD_MS) {
            this.angrySince = null;
            this.angryFrames = 0;
        }
        this.lastFrameTime = time;
        if (expression !== "angry") return expression;

        this.angrySince ??= time;
        this.angryFrames += 1;
        return this.angryFrames >= 3 && time - this.angrySince >= ANGRY_HOLD_MS ? "angry" : null;
    }
}
