// The works list belongs to the slicer. The retouch tab asks for it here and
// switches tabs; the slicer opens it as soon as it is shown again.
let requested = false;

export function requestWorks() {
  requested = true;
}

export function takeWorksRequest() {
  const was = requested;
  requested = false;
  return was;
}
