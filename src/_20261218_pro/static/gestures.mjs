const FINGERS = [
    [5, 6, 7, 8],
    [9, 10, 11, 12],
    [13, 14, 15, 16],
    [17, 18, 19, 20],
];
const PALM_POINTS = [0, 5, 9, 13, 17];
const HOLD_MS = 260;
const RELEASE_MS = 160;
const SWIPE_WINDOW_MS = 450;
const SWIPE_DISTANCE = 0.15;
const FLIP_HOLD_MS = 150;
const FLIP_TRACKING_GAP_MS = 260;
const FLIP_WINDOW_MS = 1000;
const FLIP_MAX_MOVEMENT = 0.12;

function vector(from, to) {
    return [to.x - from.x, to.y - from.y, to.z - from.z];
}

function straightness(a, b) {
    const length = Math.hypot(...a) * Math.hypot(...b);
    return length > 0 ? (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / length : 0;
}

function fingerState([base, lower, upper, tip]) {
    const proximal = vector(base, lower);
    const middle = vector(lower, upper);
    const distal = vector(upper, tip);
    const lowerJoint = straightness(proximal, middle);
    const upperJoint = straightness(middle, distal);
    const fingerLength = Math.hypot(...proximal) + Math.hypot(...middle) + Math.hypot(...distal);
    const reach = fingerLength > 0 ? Math.hypot(...vector(base, tip)) / fingerLength : 0;

    if (lowerJoint > 0.65 && upperJoint > 0.55 && reach > 0.84) return "extended";
    if (lowerJoint < 0.35 || reach < 0.74) return "folded";
    return "partial";
}

function handPose(landmarks) {
    const fingers = FINGERS.map((indices) => fingerState(indices.map((index) => landmarks[index])));
    if (fingers.every((finger) => finger === "extended")) return "palm";
    if (fingers[0] === "extended" && fingers.slice(1).every((finger) => finger === "folded")) return "first";
    if (fingers[3] === "extended" && fingers.slice(0, 3).every((finger) => finger === "folded")) return "last";
    return null;
}

function palmPosition(landmarks, time) {
    let x = 0;
    let y = 0;
    for (const index of PALM_POINTS) {
        x += landmarks[index].x;
        y += landmarks[index].y;
    }
    // The preview is mirrored. Translate the camera coordinates to screen coordinates.
    return { x: 1 - x / PALM_POINTS.length, y: y / PALM_POINTS.length, time };
}

function palmSide(landmarks) {
    const across = vector(landmarks[5], landmarks[17]);
    const along = vector(landmarks[0], landmarks[9]);
    const size = Math.hypot(...across) * Math.hypot(...along);
    if (size === 0) return 0;

    // The palm normal reverses when the same hand turns over. Near-edge views are ambiguous.
    const facing = (across[0] * along[1] - across[1] * along[0]) / size;
    return Math.abs(facing) >= 0.55 ? Math.sign(facing) : 0;
}

export class GestureDetector {
    candidate = null;
    candidateSince = 0;
    latchedPose = null;
    releasedSince = null;
    samples = [];
    swipeDirection = 0;
    swipeExtreme = 0;
    motionSince = 0;
    lastOpenPalmTime = -Infinity;
    stablePalm = null;
    palmCandidate = null;

    update(landmarks, worldLandmarks, time) {
        const pose = landmarks ? handPose(worldLandmarks ?? landmarks) : null;
        const fingerAction = this.updateFingerPose(pose, time);

        if (time - this.lastOpenPalmTime > FLIP_TRACKING_GAP_MS || pose === "first" || pose === "last") {
            this.stablePalm = null;
            this.palmCandidate = null;
        }

        if (pose !== "palm") {
            this.palmCandidate = null;
            this.samples = [];
            this.swipeDirection = 0;
            return fingerAction;
        }

        this.lastOpenPalmTime = time;
        const point = palmPosition(landmarks, time);
        const side = palmSide(landmarks);
        if (this.stablePalm && time - this.stablePalm.time > FLIP_WINDOW_MS) {
            this.stablePalm = null;
        }
        const turning = this.stablePalm && side !== this.stablePalm.side;
        const flipped = this.updatePalmSide(side, point);

        if (turning) {
            this.samples = [];
            this.swipeDirection = 0;
            return flipped ? "flip" : null;
        }
        return this.updateSwipe(point);
    }

    updatePalmSide(side, point) {
        if (side && side === this.stablePalm?.side) {
            this.stablePalm = { ...point, side };
            this.palmCandidate = null;
            return false;
        }
        if (!side) {
            this.palmCandidate = null;
            return false;
        }
        if (side !== this.palmCandidate?.side) {
            this.palmCandidate = { side, time: point.time };
            return false;
        }
        if (point.time - this.palmCandidate.time < FLIP_HOLD_MS) return false;

        const previous = this.stablePalm;
        this.stablePalm = { ...point, side };
        this.palmCandidate = null;
        return previous !== null && Math.hypot(point.x - previous.x, point.y - previous.y) <= FLIP_MAX_MOVEMENT;
    }

    updateFingerPose(pose, time) {
        const action = pose === "first" || pose === "last" ? pose : null;
        if (action !== this.candidate) {
            this.candidate = action;
            this.candidateSince = time;
        }

        if (this.latchedPose) {
            if (this.latchedPose === action) {
                this.releasedSince = null;
            } else {
                this.releasedSince ??= time;
                if (time - this.releasedSince >= RELEASE_MS) {
                    this.latchedPose = null;
                    this.releasedSince = null;
                }
            }
        }

        if (action && !this.latchedPose && time - this.candidateSince >= HOLD_MS) {
            this.latchedPose = action;
            return action;
        }
        return null;
    }

    updateSwipe(point) {
        if (this.swipeDirection) {
            const progress = (point.x - this.swipeExtreme) * this.swipeDirection;
            if (progress > 0.02) {
                this.swipeExtreme = point.x;
                this.motionSince = point.time;
            }
            if (progress > -0.045 && point.time - this.motionSince < 180) return null;
            this.swipeDirection = 0;
        }

        this.samples = this.samples.filter((sample) => point.time - sample.time <= SWIPE_WINDOW_MS);
        const start = this.samples[0];
        this.samples.push(point);
        if (!start || this.samples.length < 3 || point.time - start.time < 75) return null;

        const dx = point.x - start.x;
        const dy = point.y - start.y;
        if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return null;

        this.samples = [];
        this.swipeDirection = Math.sign(dx);
        this.swipeExtreme = point.x;
        this.motionSince = point.time;
        return dx < 0 ? "previous" : "next";
    }
}
