import type { PoseLandmark } from './workoutMetadata.ts';

/** A landmark at or above this score is treated as visible. Matches draw_joints.py. */
export const MIN_VISIBILITY = 0.5;

/** The paddler faces image-right, so forward is increasing x. */
const FORWARD_IMAGE_DIRECTION = 1;

const NOSE = 0;
const RIGHT_EAR = 8;
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const LEFT_ELBOW = 13;
const RIGHT_ELBOW = 14;
const LEFT_WRIST = 15;
const RIGHT_WRIST = 16;
const LEFT_HIP = 23;
const RIGHT_HIP = 24;

export const FORM_FEATURES = [
  'left_elbow_degrees',
  'right_elbow_degrees',
  'head_down_angle_degrees',
  'head_relative_to_torso_degrees',
  'torso_lean_degrees_forward_positive',
  'left_upper_arm_angle_degrees',
  'left_forearm_angle_degrees',
  'right_upper_arm_angle_degrees',
  'right_forearm_angle_degrees',
  'hand_line_angle_degrees_down_to_image_right',
  'right_wrist_hip_offset_torso_ratio',
  'hands_to_hip_distance_torso_ratio',
] as const;

export type FormFeature = (typeof FORM_FEATURES)[number];

export type FrameMeasurements = Record<FormFeature, number | null>;

export type ImagePoint = { x: number; y: number };

type Point = ImagePoint;

export function emptyMeasurements(): FrameMeasurements {
  return {
    left_elbow_degrees: null,
    right_elbow_degrees: null,
    head_down_angle_degrees: null,
    head_relative_to_torso_degrees: null,
    torso_lean_degrees_forward_positive: null,
    left_upper_arm_angle_degrees: null,
    left_forearm_angle_degrees: null,
    right_upper_arm_angle_degrees: null,
    right_forearm_angle_degrees: null,
    hand_line_angle_degrees_down_to_image_right: null,
    right_wrist_hip_offset_torso_ratio: null,
    hands_to_hip_distance_torso_ratio: null,
  };
}

/**
 * Body angles for one frame, in the decoded image.
 * x and y are normalized landmark coordinates. Width and height convert them to pixels
 * before any angle that depends on image shape.
 */
export function measureFrame(
  landmarks: readonly PoseLandmark[] | null,
  width: number,
  height: number,
): FrameMeasurements {
  if (width <= 0 || height <= 0) {
    throw new Error('Pose measurements need a positive frame size.');
  }
  const measurements = emptyMeasurements();
  if (!landmarks || landmarks.length === 0) return measurements;

  const leftElbow = elbowAngle(landmarks, LEFT_SHOULDER, LEFT_ELBOW, LEFT_WRIST, width, height);
  const rightElbow = elbowAngle(landmarks, RIGHT_SHOULDER, RIGHT_ELBOW, RIGHT_WRIST, width, height);
  const torso = torsoLean(landmarks, width, height);
  const hips = midpoint([
    pixelPoint(landmarks, LEFT_HIP, width, height),
    pixelPoint(landmarks, RIGHT_HIP, width, height),
  ]);
  const shoulders = midpoint([
    pixelPoint(landmarks, LEFT_SHOULDER, width, height),
    pixelPoint(landmarks, RIGHT_SHOULDER, width, height),
  ]);
  const leftArm = armSegments(landmarks, LEFT_SHOULDER, LEFT_ELBOW, LEFT_WRIST, width, height);
  const rightArm = armSegments(landmarks, RIGHT_SHOULDER, RIGHT_ELBOW, RIGHT_WRIST, width, height);
  const leftWrist = pixelPoint(landmarks, LEFT_WRIST, width, height);
  const rightWrist = pixelPoint(landmarks, RIGHT_WRIST, width, height);
  const visibleWrists = [leftWrist, rightWrist].filter((point): point is Point => point !== null);
  const hands = visibleWrists.length > 0 ? average(visibleWrists) : null;
  const torsoLength = torso?.shoulder && hips ? distance(torso.shoulder, hips) : null;

  measurements.left_elbow_degrees = leftElbow;
  measurements.right_elbow_degrees = rightElbow;
  measurements.head_down_angle_degrees = headDown(landmarks, width, height);
  measurements.head_relative_to_torso_degrees = headRelative(landmarks, shoulders, hips, width, height);
  measurements.torso_lean_degrees_forward_positive = torso?.angle ?? null;
  measurements.left_upper_arm_angle_degrees = leftArm.upper;
  measurements.left_forearm_angle_degrees = leftArm.forearm;
  measurements.right_upper_arm_angle_degrees = rightArm.upper;
  measurements.right_forearm_angle_degrees = rightArm.forearm;
  measurements.hand_line_angle_degrees_down_to_image_right = handLine(leftWrist, rightWrist);
  measurements.right_wrist_hip_offset_torso_ratio =
    rightWrist && hips && torsoLength !== null && torsoLength > 1e-8
      ? (FORWARD_IMAGE_DIRECTION * (rightWrist.x - hips.x)) / torsoLength
      : null;
  measurements.hands_to_hip_distance_torso_ratio =
    hands && hips && torsoLength !== null && torsoLength > 1e-8
      ? distance(hands, hips) / torsoLength
      : null;
  return measurements;
}

function elbowAngle(
  landmarks: readonly PoseLandmark[],
  shoulder: number,
  elbow: number,
  wrist: number,
  width: number,
  height: number,
): number | null {
  const points = [
    pixelPoint(landmarks, shoulder, width, height),
    pixelPoint(landmarks, elbow, width, height),
    pixelPoint(landmarks, wrist, width, height),
  ];
  if (points.some((point) => point === null)) return null;
  const [shoulderPoint, elbowPoint, wristPoint] = points as [Point, Point, Point];
  return jointAngle(shoulderPoint, elbowPoint, wristPoint);
}

function torsoLean(
  landmarks: readonly PoseLandmark[],
  width: number,
  height: number,
): { angle: number; shoulder: Point; hip: Point } | null {
  const shoulder = pixelPoint(landmarks, RIGHT_SHOULDER, width, height);
  const hip = pixelPoint(landmarks, RIGHT_HIP, width, height);
  if (!shoulder || !hip) return null;
  const deltaX = shoulder.x - hip.x;
  const deltaY = shoulder.y - hip.y;
  return {
    angle: toDegrees(Math.atan2(FORWARD_IMAGE_DIRECTION * deltaX, -deltaY)),
    shoulder,
    hip,
  };
}

function armSegments(
  landmarks: readonly PoseLandmark[],
  shoulder: number,
  elbow: number,
  wrist: number,
  width: number,
  height: number,
): { upper: number | null; forearm: number | null } {
  const shoulderPoint = pixelPoint(landmarks, shoulder, width, height);
  const elbowPoint = pixelPoint(landmarks, elbow, width, height);
  const wristPoint = pixelPoint(landmarks, wrist, width, height);
  if (!shoulderPoint || !elbowPoint || !wristPoint) return { upper: null, forearm: null };
  return {
    upper: segmentAngle(shoulderPoint, elbowPoint),
    forearm: segmentAngle(elbowPoint, wristPoint),
  };
}

function headDown(landmarks: readonly PoseLandmark[], width: number, height: number): number | null {
  const nose = pixelPoint(landmarks, NOSE, width, height);
  const ear = pixelPoint(landmarks, RIGHT_EAR, width, height);
  if (!nose || !ear) return null;
  const forward = FORWARD_IMAGE_DIRECTION * (nose.x - ear.x);
  if (forward < 1) return null;
  return toDegrees(Math.atan2(nose.y - ear.y, forward));
}

function headRelative(
  landmarks: readonly PoseLandmark[],
  shoulders: Point | null,
  hips: Point | null,
  width: number,
  height: number,
): number | null {
  const ear = pixelPoint(landmarks, RIGHT_EAR, width, height);
  if (!shoulders || !hips || !ear) return null;
  const torso = Math.atan2(shoulders.y - hips.y, shoulders.x - hips.x);
  const head = Math.atan2(ear.y - shoulders.y, ear.x - shoulders.x);
  return wrapSigned(toDegrees(head - torso));
}

function handLine(leftWrist: Point | null, rightWrist: Point | null): number | null {
  if (!leftWrist || !rightWrist) return null;
  const [leftmost, rightmost] = [leftWrist, rightWrist].sort((a, b) => a.x - b.x);
  const deltaX = rightmost.x - leftmost.x;
  if (deltaX < 1) return null;
  return toDegrees(Math.atan2(rightmost.y - leftmost.y, deltaX));
}

/** Mean of the visible wrists, in pixels. One visible wrist is enough. */
export function handMidpoint(
  landmarks: readonly PoseLandmark[] | null,
  width: number,
  height: number,
): ImagePoint | null {
  if (!landmarks || width <= 0 || height <= 0) return null;
  const wrists = [LEFT_WRIST, RIGHT_WRIST]
    .map((index) => pixelPoint(landmarks, index, width, height))
    .filter((point): point is Point => point !== null);
  return wrists.length > 0 ? average(wrists) : null;
}

function pixelPoint(
  landmarks: readonly PoseLandmark[],
  index: number,
  width: number,
  height: number,
): Point | null {
  const landmark = landmarks[index];
  if (!landmark || landmark.visibility === null || landmark.visibility < MIN_VISIBILITY) return null;
  return { x: landmark.x * width, y: landmark.y * height };
}

function jointAngle(start: Point, vertex: Point, end: Point): number | null {
  const towardStart = { x: start.x - vertex.x, y: start.y - vertex.y };
  const towardEnd = { x: end.x - vertex.x, y: end.y - vertex.y };
  const denominator = distance(towardStart, { x: 0, y: 0 }) * distance(towardEnd, { x: 0, y: 0 });
  if (denominator < 1e-8) return null;
  const cosine = (towardStart.x * towardEnd.x + towardStart.y * towardEnd.y) / denominator;
  return toDegrees(Math.acos(Math.min(1, Math.max(-1, cosine))));
}

function segmentAngle(start: Point, end: Point): number | null {
  const dx = FORWARD_IMAGE_DIRECTION * (end.x - start.x);
  const dy = end.y - start.y;
  if (Math.hypot(dx, dy) < 1e-8) return null;
  return toDegrees(Math.atan2(-dy, dx));
}

function midpoint(points: (Point | null)[]): Point | null {
  if (points.some((point) => point === null)) return null;
  return average(points as Point[]);
}

function average(points: Point[]): Point {
  const total = points.reduce((sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }), { x: 0, y: 0 });
  return { x: total.x / points.length, y: total.y / points.length };
}

function distance(start: Point, end: Point): number {
  return Math.hypot(end.x - start.x, end.y - start.y);
}

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

function wrapSigned(angle: number): number {
  return ((((angle + 180) % 360) + 360) % 360) - 180;
}
