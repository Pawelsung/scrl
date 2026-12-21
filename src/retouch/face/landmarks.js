// Indices into MediaPipe Face Landmarker's 478 points that this app uses.
export const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
export const EYE_A = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
export const EYE_B = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398];
export const BROW_A = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
export const BROW_B = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
export const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
// Jaw and lower cheek, top to bottom, on each side of the face.
export const JAW_A = [132, 58, 172, 136, 150];
export const JAW_B = [361, 288, 397, 365, 379];
export const JAW_WEIGHTS = [0.6, 1, 1, 0.8, 0.5];
export const CHEEK_A = 234;
export const CHEEK_B = 454;
export const FOREHEAD = 10;
export const CHIN = 152;
export const NOSE_TIP = 4;
// Flat patches of cheek, used to read the skin's colour.
export const SKIN_SAMPLES = [205, 425, 50, 280];
export const LANDMARK_COUNT = 468;
// The mouth opening (inner edge of the lips): teeth show inside it.
export const INNER_LIPS = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
// Lower eyelids, from one corner to the other.
export const LOWER_LID_A = [33, 7, 163, 144, 145, 153, 154, 155, 133];
export const LOWER_LID_B = [362, 382, 381, 380, 374, 373, 390, 249, 263];
// The sides of the nose, at its widest.
export const NOSE_WING_A = 129;
export const NOSE_WING_B = 358;
// Each cheek's blush sits between these two points.
export const BLUSH_A = [50, 205];
export const BLUSH_B = [280, 425];
// Upper eyelids, from the outer corner to the inner one, and the two rings of
// points above each: the eyelid crease, then just under the brow.
export const UPPER_LID_A = [33, 246, 161, 160, 159, 158, 157, 173, 133];
export const UPPER_LID_B = [263, 466, 388, 387, 386, 385, 384, 398, 362];
export const LID_CREASE_A = [247, 30, 29, 27, 28, 56, 190];
export const LID_CREASE_B = [467, 260, 259, 257, 258, 286, 414];
export const UNDER_BROW_A = [113, 225, 224, 223, 222, 221, 189];
export const UNDER_BROW_B = [342, 445, 444, 443, 442, 441, 413];
// The fold from each side of the nose down past the corner of the mouth.
export const SMILE_LINE_A = [129, 203, 206, 216, 212];
export const SMILE_LINE_B = [358, 423, 426, 436, 432];
// The outline of the face from each ear down to the jaw, for contour shading.
export const CONTOUR_A = [234, 93, 132, 58, 172, 136, 150];
export const CONTOUR_B = [454, 323, 361, 288, 397, 365, 379];
// Down the middle of the face.
export const BROW_GAP = 9;
export const FOREHEAD_MIDDLE = 151;
export const NOSE_BRIDGE = [168, 6, 197, 195];
export const MOUTH_CORNER_A = 61;
export const MOUTH_CORNER_B = 291;
