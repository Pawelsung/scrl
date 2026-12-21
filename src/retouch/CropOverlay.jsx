import React, { useRef } from "react";
import { moveCrop, resizeCrop } from "./cropMath.js";

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const KEY_STEP = 0.01;
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
let dragCount = 0;

/**
 * The crop box drawn over the whole frame. `rect` is in frame fractions;
 * `aspect` (width / height in those fractions) locks the shape when set.
 * onChange(rect, historyKey) is called for every move; one drag is one undo step.
 */
export default function CropOverlay({ rect, aspect, style, onChange }) {
  const rootRef = useRef(null);
  const dragRef = useRef(null);

  const start = (event, handle) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // A second finger must not start another drag or pan the photo underneath.
    event.stopPropagation();
    if (dragRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragCount += 1;
    dragRef.current = { id: event.pointerId, handle, x: event.clientX, y: event.clientY, rect, key: `crop:drag:${dragCount}` };
  };

  const move = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const box = rootRef.current.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return;
    const dx = (event.clientX - drag.x) / box.width;
    const dy = (event.clientY - drag.y) / box.height;
    const next = drag.handle === "move" ? moveCrop(drag.rect, dx, dy) : resizeCrop(drag.rect, drag.handle, dx, dy, { aspect });
    onChange(next, drag.key);
  };

  const end = (event) => {
    if (dragRef.current?.id === event.pointerId) dragRef.current = null;
  };

  const onKeyDown = (event) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const [dx, dy] = arrow.map((value) => value * KEY_STEP);
    const next = event.shiftKey ? resizeCrop(rect, dx ? "e" : "s", dx, dy, { aspect }) : moveCrop(rect, dx, dy);
    onChange(next, event.shiftKey ? "crop:key-size" : "crop:key-move");
  };

  const drag = (handle) => ({
    onPointerDown: (event) => start(event, handle),
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  });

  const boxStyle = {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  };

  return (
    <div ref={rootRef} className="retouch-crop" style={style} onDoubleClick={(event) => event.stopPropagation()}>
      <div className="retouch-crop__shade" aria-hidden="true">
        <div className="retouch-crop__hole" style={boxStyle} />
      </div>
      <div
        className="retouch-crop__box"
        style={boxStyle}
        tabIndex={0}
        role="group"
        aria-label="裁切框：方向鍵移動，Shift 加方向鍵改變大小"
        onKeyDown={onKeyDown}
        {...drag("move")}
      >
        <span className="retouch-crop__grid retouch-crop__grid--v" aria-hidden="true" />
        <span className="retouch-crop__grid retouch-crop__grid--h" aria-hidden="true" />
        {HANDLES.map((handle) => (
          <span key={handle} className={`retouch-crop__handle retouch-crop__handle--${handle}`} aria-hidden="true" {...drag(handle)} />
        ))}
      </div>
    </div>
  );
}
