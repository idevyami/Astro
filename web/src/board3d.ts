import * as THREE from "three";

interface PinMeshRef {
  side: "left" | "right";
  index: number;
  mesh: THREE.Mesh;
  baseMat: THREE.MeshStandardMaterial;
}

function createPcbSilkscreenTexture(boardId: string, bgHex: string, traceHex: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle copper trace routing pattern
  ctx.strokeStyle = traceHex;
  ctx.lineWidth = 3;
  for (let i = 0; i < 16; i++) {
    const y = 160 + i * 44;
    ctx.beginPath();
    ctx.moveTo(46, y);
    ctx.lineTo(130 + (i % 4) * 18, y);
    ctx.lineTo(165 + (i % 4) * 18, y + 18);
    ctx.lineTo(235, y + 18);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(466, y);
    ctx.lineTo(382 - (i % 3) * 18, y);
    ctx.lineTo(345 - (i % 3) * 18, y - 16);
    ctx.lineTo(278, y - 16);
    ctx.stroke();
  }

  // White silkscreen border & fiducial vias
  ctx.strokeStyle = "rgba(226, 232, 240, 0.32)";
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, c.width - 36, c.height - 36);

  // Gold via dots
  ctx.fillStyle = "#e5b842";
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.arc(170 + (i % 3) * 85, 580 + Math.floor(i / 3) * 65, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Board Silkscreen Typography
  ctx.fillStyle = "rgba(241, 245, 249, 0.72)";
  ctx.font = 'bold 26px "JetBrains Mono", monospace';
  ctx.textAlign = "center";
  const title =
    boardId === "uno"
      ? "ARDUINO UNO R3"
      : boardId === "nano"
      ? "ARDUINO NANO V3"
      : boardId === "mega"
      ? "ARDUINO MEGA 2560"
      : boardId === "teensy41"
      ? "TEENSY 4.1 · ARM M7"
      : boardId === "pico"
      ? "RASPBERRY PI PICO"
      : boardId === "stm32"
      ? "STM32F103 BLUE PILL"
      : boardId === "esp32s3"
      ? "ESP32-S3 DevKitC"
      : "ESP32 DEVKIT V1";
  ctx.fillText(title, c.width / 2, 620);

  ctx.font = '18px "JetBrains Mono", monospace';
  ctx.fillStyle = "rgba(148, 163, 184, 0.68)";
  ctx.fillText("ASTRO HARDWARE STUDIO", c.width / 2, 654);

  // Corner mounting hole gold pads
  for (const [mx, my] of [
    [42, 42],
    [c.width - 42, 42],
    [42, c.height - 42],
    [c.width - 42, c.height - 42],
  ]) {
    ctx.beginPath();
    ctx.arc(mx, my, 18, 0, Math.PI * 2);
    ctx.fillStyle = "#d4a438";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(mx, my, 10, 0, Math.PI * 2);
    ctx.fillStyle = "#07090f";
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

function createShieldTexture(label: string, sub: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, "#dde4ee");
  grad.addColorStop(0.5, "#b8c4d6");
  grad.addColorStop(1, "#9aa8bd");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = "rgba(30,41,59,0.28)";
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, 232, 232);

  ctx.fillStyle = "#1e293b";
  ctx.font = 'bold 24px "JetBrains Mono", monospace';
  ctx.textAlign = "center";
  ctx.fillText(label, 128, 118);

  ctx.font = '16px "JetBrains Mono", monospace';
  ctx.fillStyle = "#334155";
  ctx.fillText(sub, 128, 152);
  ctx.fillText("FCC ID: 2AC7Z", 128, 186);

  return new THREE.CanvasTexture(c);
}

/**
 * Interactive 3D Microcontroller PCB Renderer (ESP32, ESP32-S3, Arduino Uno, Teensy 4.1).
 * Features procedural FR-4 copper-trace silkscreen, laser-etched RF shield, PCB meander antenna,
 * USB-UART bridge IC, SOT-223 regulator, SMD passives, gold headers, and live pin highlighting.
 */
export class Board3DViewer {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private boardGroup: THREE.Group;
  private arcsGroup: THREE.Group;
  private pcbMesh: THREE.Mesh | null = null;
  private pinRefs: PinMeshRef[] = [];
  private pinOverlayStates = new Map<string, "normal" | "used" | "planned" | "conflict" | "filter" | "dim">();
  private activeHighlightKey: string | null = null;
  private xrayMode = false;
  private explodeMode = false;
  private explodeFactor = 0;
  private signalPulse = true;
  private showArcs = true;
  private baseYMap = new WeakMap<THREE.Object3D, number>();
  private calloutSprite: THREE.Sprite | null = null;
  private beacon: THREE.Mesh | null = null;
  private txLedMat: THREE.MeshStandardMaterial | null = null;
  private animId = 0;
  private disposed = false;

  private radius = 5.4;
  private theta = 0.52;
  private phi = 0.92;
  private dragging = false;
  private dragMoved = false;
  private lastX = 0;
  private lastY = 0;
  private autoRotate = true;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private onPinHoverCb: ((side: "left" | "right", index: number) => void) | null = null;
  private onPinClickCb: ((side: "left" | "right", index: number) => void) | null = null;

  private onMouseDown: (e: MouseEvent) => void;
  private onMouseUp: () => void;
  private onMouseMove: (e: MouseEvent) => void;
  private onClick: (e: MouseEvent) => void;
  private onDblClick: () => void;
  private onWheel: (e: WheelEvent) => void;

  private highlightMat = new THREE.MeshStandardMaterial({
    color: 0x60a5fa,
    emissive: 0x3b82f6,
    emissiveIntensity: 1.6,
    metalness: 0.4,
    roughness: 0.2,
  });
  private usedMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 1.15,
    metalness: 0.45,
    roughness: 0.25,
  });
  private plannedMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 1.1,
    metalness: 0.45,
    roughness: 0.25,
  });
  private conflictMat = new THREE.MeshStandardMaterial({
    color: 0xfb7185,
    emissive: 0xe11d48,
    emissiveIntensity: 1.55,
    metalness: 0.35,
    roughness: 0.22,
  });
  private filterMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 1.1,
    metalness: 0.55,
    roughness: 0.25,
  });
  private dimMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.35,
    roughness: 0.72,
  });

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();

    const w = Math.max(container.clientWidth, 240);
    const h = Math.max(container.clientHeight, 260);
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 100);
    this.updateCamera();

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    container.innerHTML = "";
    container.appendChild(this.renderer.domElement);

    // Studio lighting for realistic metal, copper, and gold reflections
    this.scene.add(new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.85));

    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(4, 7, 5);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0x3b82f6, 0.85);
    fill.position.set(-5, 3, -4);
    this.scene.add(fill);

    const rim = new THREE.PointLight(0xe5484d, 1.05, 14);
    rim.position.set(2, -1.5, -3);
    this.scene.add(rim);

    // Subtle floating grid platform + glowing cyan calibration ring
    const grid = new THREE.GridHelper(8, 16, 0x26304a, 0x131826);
    grid.position.y = -0.85;
    this.scene.add(grid);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.15, 2.2, 64),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.84;
    this.scene.add(ring);

    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);
    this.arcsGroup = new THREE.Group();
    this.scene.add(this.arcsGroup);

    const dom = this.renderer.domElement;
    dom.style.cursor = "grab";
    dom.title = "Drag to orbit · Click/hover pins to inspect · Double-click to reset camera";
    this.onMouseDown = (e: MouseEvent) => {
      this.dragging = true;
      this.dragMoved = false;
      this.autoRotate = false;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      dom.style.cursor = "grabbing";
    };
    this.onMouseUp = () => {
      this.dragging = false;
      dom.style.cursor = "grab";
    };
    this.onMouseMove = (e: MouseEvent) => {
      if (this.dragging) {
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.dragMoved = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.theta -= dx * 0.008;
        this.phi = Math.max(0.18, Math.min(Math.PI * 0.48, this.phi - dy * 0.008));
        this.updateCamera();
        return;
      }
      const hit = this.pickPinAt(e);
      if (hit) {
        dom.style.cursor = "pointer";
        this.highlightPin(hit.side, hit.index);
        this.onPinHoverCb?.(hit.side, hit.index);
      } else {
        dom.style.cursor = "grab";
      }
    };
    this.onClick = (e: MouseEvent) => {
      if (this.dragMoved) return;
      const hit = this.pickPinAt(e);
      if (hit) {
        this.autoRotate = false;
        this.highlightPin(hit.side, hit.index);
        this.onPinClickCb?.(hit.side, hit.index);
      }
    };
    this.onDblClick = () => this.resetCamera();
    this.onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.radius = Math.max(2.8, Math.min(9.5, this.radius + e.deltaY * 0.004));
      this.updateCamera();
    };

    dom.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    dom.addEventListener("click", this.onClick);
    dom.addEventListener("dblclick", this.onDblClick);
    dom.addEventListener("wheel", this.onWheel, { passive: false });

    this.buildBoard("esp32", 15, 15);
    this.animate();
  }

  public setPinCallbacks(cbs: {
    onHover?: (side: "left" | "right", index: number) => void;
    onClick?: (side: "left" | "right", index: number) => void;
  }) {
    this.onPinHoverCb = cbs.onHover || null;
    this.onPinClickCb = cbs.onClick || null;
  }

  public resetCamera() {
    this.radius = 5.4;
    this.theta = 0.52;
    this.phi = 0.92;
    this.updateCamera();
  }

  public setCameraPreset(preset: "iso" | "top" | "bottom" | "side" | "front" | "rear") {
    this.autoRotate = false;
    if (preset === "top") {
      this.radius = 5.1;
      this.theta = Math.PI * 0.5;
      this.phi = 0.14;
    } else if (preset === "bottom") {
      this.radius = 5.1;
      this.theta = Math.PI * 0.5;
      this.phi = Math.PI - 0.22;
    } else if (preset === "side") {
      this.radius = 5.2;
      this.theta = 0.02;
      this.phi = 1.26;
    } else if (preset === "front") {
      this.radius = 4.9;
      this.theta = Math.PI * 0.5;
      this.phi = 1.24;
    } else if (preset === "rear") {
      this.radius = 4.9;
      this.theta = -Math.PI * 0.5;
      this.phi = 1.18;
    } else {
      this.radius = 5.4;
      this.theta = 0.52;
      this.phi = 0.92;
    }
    this.updateCamera();
  }

  public setExplodeMode(enabled: boolean) {
    this.explodeMode = enabled;
  }

  public setSignalPulse(enabled: boolean) {
    this.signalPulse = enabled;
    if (!enabled) {
      this.usedMat.emissiveIntensity = 1.15;
      this.plannedMat.emissiveIntensity = 1.1;
      this.conflictMat.emissiveIntensity = 1.55;
    }
  }

  public setShowArcs(enabled: boolean) {
    this.showArcs = enabled;
    this.arcsGroup.visible = enabled;
  }

  public setAutoRotate(enabled: boolean) {
    this.autoRotate = enabled;
  }

  public isAutoRotate(): boolean {
    return this.autoRotate;
  }

  public setXrayMode(enabled: boolean) {
    this.xrayMode = enabled;
    if (!this.pcbMesh) return;
    const mats = Array.isArray(this.pcbMesh.material) ? this.pcbMesh.material : [this.pcbMesh.material];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      std.transparent = enabled;
      std.opacity = enabled ? 0.34 : 1.0;
      std.needsUpdate = true;
    }
  }

  private pickPinAt(e: MouseEvent): PinMeshRef | null {
    if (this.pinRefs.length === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
      return null;
    }
    this.pointer.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pinRefs.map((p) => p.mesh), false);
    if (hits.length === 0) return null;
    const mesh = hits[0].object;
    return this.pinRefs.find((p) => p.mesh === mesh) || null;
  }

  private updateCamera() {
    this.camera.position.set(
      this.radius * Math.sin(this.phi) * Math.cos(this.theta),
      this.radius * Math.cos(this.phi),
      this.radius * Math.sin(this.phi) * Math.sin(this.theta)
    );
    this.camera.lookAt(0, 0, 0);
  }

  public resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private isSharedMat(m: THREE.Material): boolean {
    return (
      m === this.highlightMat ||
      m === this.usedMat ||
      m === this.plannedMat ||
      m === this.conflictMat ||
      m === this.filterMat ||
      m === this.dimMat
    );
  }

  private disposeObjectTree(root: THREE.Object3D) {
    const disposedMats = new Set<THREE.Material>();
    const disposedTex = new Set<THREE.Texture>();
    const handleMat = (m: THREE.Material | undefined) => {
      if (!m || this.isSharedMat(m) || disposedMats.has(m)) return;
      const std = m as THREE.MeshStandardMaterial;
      if (std.map && !disposedTex.has(std.map)) {
        std.map.dispose();
        disposedTex.add(std.map);
      }
      m.dispose();
      disposedMats.add(m);
    };
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && typeof mesh.geometry.dispose === "function") {
        mesh.geometry.dispose();
      }
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach(handleMat);
      } else if (mesh.material) {
        handleMat(mesh.material);
      }
    });
  }

  public buildBoard(boardId: string, leftCount: number, rightCount: number) {
    this.clearPinCallout();
    this.disposeObjectTree(this.arcsGroup);
    this.arcsGroup.clear();
    this.disposeObjectTree(this.boardGroup);
    this.boardGroup.clear();
    this.pinRefs = [];
    this.beacon = null;
    this.txLedMat = null;
    this.explodeFactor = 0;
    this.arcsGroup.position.y = 0;

    const isUno = boardId === "uno";
    const isNano = boardId === "nano";
    const isMega = boardId === "mega";
    const isTeensy = boardId === "teensy41";
    const isPico = boardId === "pico";
    const isStm32 = boardId === "stm32";
    const isS3 = boardId === "esp32s3";
    const isEsp = !isUno && !isNano && !isMega && !isTeensy && !isPico && !isStm32;

    const pcbBgHex =
      isUno || isMega ? "#0b4d6e" : isNano ? "#0e487a" : isTeensy ? "#0b3d2c" : isPico ? "#0c5e34" : isStm32 ? "#103b8c" : "#111622";
    const traceHex =
      isUno || isMega || isNano ? "rgba(56,189,248,0.18)" : isTeensy || isPico ? "rgba(52,211,153,0.18)" : isStm32 ? "rgba(96,165,250,0.18)" : "rgba(148,163,184,0.13)";
    const pcbSideColor =
      isUno || isMega ? 0x083852 : isNano ? 0x0a355c : isTeensy ? 0x082e21 : isPico ? 0x094727 : isStm32 ? 0x0b2a66 : 0x161c2a;
    const pcbW = isUno || isMega ? 2.55 : isNano ? 1.18 : isTeensy ? 1.32 : isPico ? 1.42 : isStm32 ? 1.36 : 1.78;
    const pcbL = isMega ? 4.35 : isUno ? 3.25 : isNano ? 3.0 : isTeensy ? 3.65 : isPico ? 3.45 : isStm32 ? 3.5 : 3.4;

    const pcbTopTex = createPcbSilkscreenTexture(boardId, pcbBgHex, traceHex);
    const pcbTopMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pcbTopTex || undefined,
      metalness: 0.2,
      roughness: 0.42,
    });
    const pcbSideMat = new THREE.MeshStandardMaterial({
      color: pcbSideColor,
      metalness: 0.22,
      roughness: 0.5,
    });

    // 1. Multi-material Fiberglass PCB Body (textured top face)
    const pcb = new THREE.Mesh(new THREE.BoxGeometry(pcbW, 0.12, pcbL), [
      pcbSideMat,
      pcbSideMat,
      pcbTopMat,
      pcbSideMat,
      pcbSideMat,
      pcbSideMat,
    ]);
    this.pcbMesh = pcb;
    this.boardGroup.add(pcb);
    if (this.xrayMode) this.setXrayMode(true);

    const metalMat = new THREE.MeshStandardMaterial({ color: 0xdce3ee, metalness: 0.92, roughness: 0.18 });
    const icMat = new THREE.MeshStandardMaterial({ color: 0x12151c, metalness: 0.32, roughness: 0.42 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf4c542, metalness: 0.92, roughness: 0.22 });

    // Corner ENIG Gold Mounting Pads / Standoff Rings
    for (const [mx, mz] of [
      [pcbW * 0.5 - 0.14, pcbL * 0.5 - 0.14],
      [-pcbW * 0.5 + 0.14, pcbL * 0.5 - 0.14],
      [pcbW * 0.5 - 0.14, -pcbL * 0.5 + 0.14],
      [-pcbW * 0.5 + 0.14, -pcbL * 0.5 + 0.14],
    ]) {
      const pad = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.022, 8, 18), goldMat);
      pad.rotation.x = Math.PI / 2;
      pad.position.set(mx, 0.065, mz);
      this.boardGroup.add(pad);
    }
    const smdCapMat = new THREE.MeshStandardMaterial({ color: 0xc29b61, metalness: 0.2, roughness: 0.5 });

    // 2. Main MCU / RF Module (anatomically distinct per board)
    if (isEsp) {
      const modPcb = new THREE.Mesh(
        new THREE.BoxGeometry(1.14, 0.04, 1.54),
        new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.5 })
      );
      modPcb.position.set(0, 0.08, -0.82);
      this.boardGroup.add(modPcb);

      const shieldTex = createShieldTexture(isS3 ? "ESP32-S3" : "ESP-WROOM", isS3 ? "WROOM-1 · 8MB" : "32 · 240MHz");
      const shieldTopMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: shieldTex || undefined,
        metalness: 0.85,
        roughness: 0.24,
      });
      const shield = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.17, 1.1), [
        metalMat,
        metalMat,
        shieldTopMat,
        metalMat,
        metalMat,
        metalMat,
      ]);
      shield.position.set(0, 0.17, -0.68);
      this.boardGroup.add(shield);

      for (let m = 0; m < 5; m++) {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.018, 0.26), goldMat);
        seg.position.set(-0.36 + m * 0.18, 0.105, -1.4);
        this.boardGroup.add(seg);
        if (m < 4) {
          const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.018, 0.05), goldMat);
          bridge.position.set(-0.27 + m * 0.18, 0.105, m % 2 === 0 ? -1.51 : -1.29);
          this.boardGroup.add(bridge);
        }
      }

      const uartIc = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.32), icMat);
      uartIc.position.set(0, 0.09, 0.62);
      uartIc.rotation.y = Math.PI / 4;
      this.boardGroup.add(uartIc);

      const regBody = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.18), icMat);
      regBody.position.set(-0.34, 0.1, 0.25);
      this.boardGroup.add(regBody);
      const regTab = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.09), metalMat);
      regTab.position.set(-0.34, 0.08, 0.13);
      this.boardGroup.add(regTab);

      if (isS3) {
        // Second Native USB-OTG Port + Addressable RGB LED on ESP32-S3
        const usb2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.38), metalMat);
        usb2.position.set(-0.46, 0.14, pcbL * 0.5 - 0.1);
        this.boardGroup.add(usb2);
        const rgbLed = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.06, 0.16),
          new THREE.MeshStandardMaterial({ color: 0xa855f7, emissive: 0x9333ea, emissiveIntensity: 2.0 })
        );
        rgbLed.position.set(0.36, 0.09, 0.26);
        this.boardGroup.add(rgbLed);
      }
    } else if (isUno) {
      const ic = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 1.56), icMat);
      ic.position.set(0.18, 0.13, -0.1);
      this.boardGroup.add(ic);
      for (let i = 0; i < 14; i++) {
        const z = -0.74 + i * 0.114;
        for (const xOff of [-0.3, 0.3]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.03), metalMat);
          leg.position.set(0.18 + xOff, 0.09, -0.1 + z);
          this.boardGroup.add(leg);
        }
      }
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.56), icMat);
      barrel.position.set(0.56, 0.27, pcbL * 0.5 - 0.24);
      this.boardGroup.add(barrel);
      const xtal = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.36), metalMat);
      xtal.position.set(-0.38, 0.1, 0.25);
      this.boardGroup.add(xtal);
    } else if (isNano) {
      // Arduino Nano: 45°-rotated TQFP-32 ATmega328P + central reset tactile button + 2x3 gold ICSP header at top
      const tqfp = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.46), icMat);
      tqfp.position.set(0, 0.1, 0.08);
      tqfp.rotation.y = Math.PI / 4;
      this.boardGroup.add(tqfp);

      const whiteCap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.09, 14), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
      whiteCap.position.set(0, 0.13, -0.68);
      this.boardGroup.add(whiteCap);

      // 2x3 Gold ICSP Header at nose
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 3; col++) {
          const icspPin = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 8), goldMat);
          icspPin.position.set(-0.14 + col * 0.14, 0.2, -1.24 + row * 0.14);
          this.boardGroup.add(icspPin);
        }
      }
    } else if (isMega) {
      // Arduino Mega 2560: Large QFP-100 ATmega2560 + DC barrel jack + 16MHz crystal + rear 2x18 digital header block
      const mcu = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.92), icMat);
      mcu.position.set(0.08, 0.12, -0.15);
      this.boardGroup.add(mcu);
      // Metallic QFP lead frame borders
      for (const [lx, lz, lw, ld] of [
        [0.08, -0.65, 0.84, 0.08],
        [0.08, 0.35, 0.84, 0.08],
        [-0.42, -0.15, 0.08, 0.84],
        [0.58, -0.15, 0.08, 0.84],
      ]) {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.04, ld), metalMat);
        frame.position.set(lx, 0.08, lz);
        this.boardGroup.add(frame);
      }
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.56), icMat);
      barrel.position.set(0.58, 0.27, pcbL * 0.5 - 0.26);
      this.boardGroup.add(barrel);
      const xtal = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.4), metalMat);
      xtal.position.set(-0.55, 0.1, 0.65);
      this.boardGroup.add(xtal);
      // Signature Mega 2560 Dual-Row Rear Header Block (D22–D53)
      const rearBlock = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.22, 0.3), new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.7 }));
      rearBlock.position.set(0, 0.17, -pcbL * 0.5 + 0.26);
      this.boardGroup.add(rearBlock);
      for (let i = 0; i < 16; i++) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 6), goldMat);
        p.position.set(-0.82 + i * 0.11, 0.2, -pcbL * 0.5 + 0.26);
        this.boardGroup.add(p);
      }
    } else if (isPico) {
      // Raspberry Pi Pico: Square RP2040 QFN-56 + White BOOTSEL button + 3-pin SWD debug header + Gold Castellations
      const rp2040 = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 0.54), icMat);
      rp2040.position.set(0, 0.1, 0.05);
      this.boardGroup.add(rp2040);

      const flashIc = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.26), icMat);
      flashIc.position.set(0, 0.09, -0.58);
      this.boardGroup.add(flashIc);

      const bootselBase = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.18), metalMat);
      bootselBase.position.set(-0.22, 0.1, 0.72);
      this.boardGroup.add(bootselBase);
      const bootselBtn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 0.08, 12),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
      );
      bootselBtn.position.set(-0.22, 0.15, 0.72);
      this.boardGroup.add(bootselBtn);

      // 3-Pin SWD Debug Header at bottom edge
      for (let i = 0; i < 3; i++) {
        const swd = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.26, 8), goldMat);
        swd.position.set(-0.16 + i * 0.16, 0.16, -pcbL * 0.5 + 0.18);
        this.boardGroup.add(swd);
      }
    } else if (isStm32) {
      // STM32F103C8T6 Blue Pill: 45° LQFP-48 + Yellow BOOT0/BOOT1 jumpers + 8MHz Crystal + 4-pin SWD
      const stmIc = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.09, 0.56), icMat);
      stmIc.position.set(0, 0.105, -0.15);
      stmIc.rotation.y = Math.PI / 4;
      this.boardGroup.add(stmIc);

      const xtal = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.34), metalMat);
      xtal.position.set(0, 0.095, -0.82);
      this.boardGroup.add(xtal);

      // Signature Yellow BOOT0 & BOOT1 Jumper Shunts
      const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
      for (const zOff of [0.58, 0.82]) {
        const jmp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.12), yellowMat);
        jmp.position.set(0, 0.16, zOff);
        this.boardGroup.add(jmp);
      }

      // 4-Pin SWD Header at top edge
      for (let i = 0; i < 4; i++) {
        const swd = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.3, 8), goldMat);
        swd.position.set(-0.24 + i * 0.16, 0.18, -pcbL * 0.5 + 0.16);
        this.boardGroup.add(swd);
      }
    } else {
      // Teensy 4.1: NXP i.MX RT1062 QFP + MicroSD Metal Cage
      const imx = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.68), icMat);
      imx.position.set(0, 0.11, -0.12);
      this.boardGroup.add(imx);

      const sdCage = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.72), metalMat);
      sdCage.position.set(0, 0.11, -1.25);
      this.boardGroup.add(sdCage);
    }

    // SMD Decoupling Capacitors (0603)
    for (const [cx, cz] of [
      [0.28, 0.26],
      [0.28, 0.38],
      [-0.22, 0.85],
      [0.24, 0.85],
    ]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.045, 0.05), smdCapMat);
      cap.position.set(cx, 0.082, cz);
      this.boardGroup.add(cap);
    }

    // 3. Silver USB-C / Micro-USB / USB-B Port with dark inner cavity
    const isUsbB = isUno || isMega;
    const usbW = isUsbB ? 0.56 : isNano || isPico || isStm32 ? 0.42 : 0.48;
    const usbH = isUsbB ? 0.44 : 0.18;
    const usbX = isUsbB ? -0.58 : isS3 ? 0.34 : 0;
    const usb = new THREE.Mesh(new THREE.BoxGeometry(usbW, usbH, 0.42), metalMat);
    usb.position.set(usbX, isUsbB ? 0.28 : 0.15, pcbL * 0.5 - 0.1);
    this.boardGroup.add(usb);

    const usbCavity = new THREE.Mesh(new THREE.BoxGeometry(usbW * 0.72, usbH * 0.55, 0.04), icMat);
    usbCavity.position.set(usbX, isUsbB ? 0.28 : 0.15, pcbL * 0.5 + 0.105);
    this.boardGroup.add(usbCavity);

    // 4. Tactile EN / BOOT Pushbuttons
    const btnBaseMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ef, metalness: 0.75, roughness: 0.28 });
    const btnCapMat = new THREE.MeshStandardMaterial({ color: 0x1d222f, roughness: 0.55 });
    for (const xSign of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.16), btnBaseMat);
      sw.position.set(xSign * (isTeensy ? 0.26 : 0.42), 0.1, pcbL * 0.5 - 0.46);
      this.boardGroup.add(sw);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 12), btnCapMat);
      cap.position.set(xSign * (isTeensy ? 0.26 : 0.42), 0.16, pcbL * 0.5 - 0.46);
      this.boardGroup.add(cap);
    }

    // 5. Glowing Power (Crimson) & TX (Cobalt) SMD LEDs
    const pwrLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.06, 0.07),
      new THREE.MeshStandardMaterial({ color: 0xff4d54, emissive: 0xe5484d, emissiveIntensity: 2.2 })
    );
    pwrLed.position.set(-0.34, 0.09, pcbL * 0.5 - 0.76);
    this.boardGroup.add(pwrLed);

    this.txLedMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      emissive: 0x3b82f6,
      emissiveIntensity: 1.8,
    });
    const txLed = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.07), this.txLedMat);
    txLed.position.set(0.34, 0.09, pcbL * 0.5 - 0.76);
    this.boardGroup.add(txLed);

    // 6. Gold-Plated Pin Headers (Left & Right) with Black Shrouds
    const shroudMat = new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.75 });
    const addHeaderRow = (side: "left" | "right", count: number) => {
      const x = (side === "left" ? -1 : 1) * (pcbW * 0.5 - 0.14);
      const span = pcbL - 0.52;
      const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.17, span + 0.12), shroudMat);
      shroud.position.set(x, 0.14, 0.02);
      this.boardGroup.add(shroud);

      for (let i = 0; i < count; i++) {
        const z = -span * 0.5 + (count > 1 ? (i / (count - 1)) * span : 0) + 0.02;
        const pinMat = goldMat.clone();
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.44, 8), pinMat);
        pin.position.set(x, 0.18, z);
        this.boardGroup.add(pin);
        this.pinRefs.push({ side, index: i, mesh: pin, baseMat: pinMat });
      }
    };

    addHeaderRow("left", leftCount);
    addHeaderRow("right", rightCount);

    // Highlight beacon ring
    const ringGeo = new THREE.TorusGeometry(0.11, 0.02, 10, 24);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa });
    this.beacon = new THREE.Mesh(ringGeo, ringMat);
    this.beacon.rotation.x = Math.PI / 2;
    this.beacon.visible = false;
    this.boardGroup.add(this.beacon);

    // Record baseline Y for smooth Exploded View animation
    this.boardGroup.children.forEach((child) => {
      this.baseYMap.set(child, child.position.y);
    });
  }

  public setBusArcs(
    arcs: Array<{
      fromSide: "left" | "right";
      fromIndex: number;
      toSide: "left" | "right";
      toIndex: number;
      colorHex: number;
    }>,
  ) {
    this.disposeObjectTree(this.arcsGroup);
    this.arcsGroup.clear();
    this.arcsGroup.visible = this.showArcs;
    for (const arc of arcs) { 
      const a = this.pinRefs.find((p) => p.side === arc.fromSide && p.index === arc.fromIndex);
      const b = this.pinRefs.find((p) => p.side === arc.toSide && p.index === arc.toIndex);
      if (!a || !b) continue;
      const p0 = new THREE.Vector3(a.mesh.position.x, 0.4, a.mesh.position.z);
      const p2 = new THREE.Vector3(b.mesh.position.x, 0.4, b.mesh.position.z);
      const mid = p0.clone().add(p2).multiplyScalar(0.5);
      mid.y = 0.78 + p0.distanceTo(p2) * 0.22;
      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
      const geo = new THREE.TubeGeometry(curve, 24, 0.018, 6, false);
      const mat = new THREE.MeshBasicMaterial({ color: arc.colorHex, transparent: true, opacity: 0.85 });
      this.arcsGroup.add(new THREE.Mesh(geo, mat));
    }
  }

  public setPinCallout(side: "left" | "right", index: number, title: string, subtitle?: string) {
    if (typeof document === "undefined") return;
    const hit = this.pinRefs.find((p) => p.side === side && p.index === index);
    if (!hit) return;
    if (this.calloutSprite) {
      this.boardGroup.remove(this.calloutSprite);
      const sm = this.calloutSprite.material as THREE.SpriteMaterial;
      sm.map?.dispose();
      sm.dispose();
      this.calloutSprite = null;
    }
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 84;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "rgba(8, 12, 22, 0.92)";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 4;
    ctx.fillRect(4, 4, 248, 76);
    ctx.strokeRect(4, 4, 248, 76);
    ctx.fillStyle = "#f8fafc";
    ctx.font = 'bold 26px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.fillText(title.slice(0, 14), 128, 36);
    ctx.fillStyle = "#7dd3fc";
    ctx.font = '18px "JetBrains Mono", monospace';
    ctx.fillText((subtitle || "").slice(0, 18), 128, 64);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(1.05, 0.35, 1);
    sprite.position.set(hit.mesh.position.x, 0.72, hit.mesh.position.z);
    this.calloutSprite = sprite;
    this.boardGroup.add(sprite);
  }

  public clearPinCallout() {
    if (!this.calloutSprite) return;
    this.boardGroup.remove(this.calloutSprite);
    const sm = this.calloutSprite.material as THREE.SpriteMaterial;
    sm.map?.dispose();
    sm.dispose();
    this.calloutSprite = null;
  }

  private materialForPin(p: PinMeshRef): THREE.Material {
    const key = `${p.side}:${p.index}`;
    if (this.activeHighlightKey === key) return this.highlightMat;
    const st = this.pinOverlayStates.get(key) || "normal";
    if (st === "conflict") return this.conflictMat;
    if (st === "used") return this.usedMat;
    if (st === "planned") return this.plannedMat;
    if (st === "filter") return this.filterMat;
    if (st === "dim") return this.dimMat;
    return p.baseMat;
  }

  private applyPinVisuals() {
    for (const p of this.pinRefs) {
      const key = `${p.side}:${p.index}`;
      const isHighlighted = this.activeHighlightKey === key;
      const st = this.pinOverlayStates.get(key) || "normal";
      p.mesh.material = this.materialForPin(p);
      const scale = isHighlighted ? 1.55 : st === "conflict" ? 1.28 : st === "used" || st === "planned" || st === "filter" ? 1.15 : 1.0;
      p.mesh.scale.setScalar(scale);
    }
  }

  public setPinStates(states: Map<string, "normal" | "used" | "planned" | "conflict" | "filter" | "dim">) {
    this.pinOverlayStates = new Map(states);
    this.applyPinVisuals();
  }

  public highlightPin(side: "left" | "right", index: number) {
    this.activeHighlightKey = `${side}:${index}`;
    this.applyPinVisuals();
    const hit = this.pinRefs.find((p) => p.side === side && p.index === index);
    if (hit && this.beacon) {
      this.beacon.position.set(hit.mesh.position.x, 0.36, hit.mesh.position.z);
      this.beacon.visible = true;
    }
  }

  public clearHighlight() {
    this.activeHighlightKey = null;
    this.applyPinVisuals();
    if (this.beacon) this.beacon.visible = false;
    this.clearPinCallout();
  }

  private animate = () => {
    if (this.disposed) return;
    this.animId = requestAnimationFrame(this.animate);
    if (this.container.clientWidth === 0 || this.container.clientHeight === 0) return;
    const t = performance.now() * 0.001;
    if (this.autoRotate) {
      this.theta += 0.004;
      this.updateCamera();
    }
    if (this.txLedMat) {
      this.txLedMat.emissiveIntensity = 0.8 + Math.abs(Math.sin(t * 5.0)) * 1.6;
    }
    if (this.signalPulse) {
      const pulse = 0.75 + Math.abs(Math.sin(t * 3.4)) * 1.15;
      this.usedMat.emissiveIntensity = pulse;
      this.plannedMat.emissiveIntensity = 0.7 + Math.abs(Math.cos(t * 2.8)) * 1.1;
      this.conflictMat.emissiveIntensity = 0.9 + Math.abs(Math.sin(t * 6.5)) * 1.5;
    }
    const targetExplode = this.explodeMode ? 1 : 0;
    if (Math.abs(this.explodeFactor - targetExplode) > 0.005) {
      this.explodeFactor += (targetExplode - this.explodeFactor) * 0.12;
      this.arcsGroup.position.y = this.explodeFactor * 0.45;
      this.boardGroup.children.forEach((child) => {
        if (child === this.pcbMesh || child === this.beacon || child === this.calloutSprite) return;
        const baseY = this.baseYMap.get(child);
        if (baseY !== undefined) {
          child.position.y = baseY + this.explodeFactor * (baseY > 0.12 ? 0.45 : 0.22);
        }
      });
    }
    if (this.beacon && this.beacon.visible) {
      const s = 1.0 + Math.sin(t * 6.0) * 0.2;
      this.beacon.scale.set(s, s, 1);
    }
    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.animId);
    const dom = this.renderer.domElement;
    dom.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    dom.removeEventListener("click", this.onClick);
    dom.removeEventListener("dblclick", this.onDblClick);
    dom.removeEventListener("wheel", this.onWheel);
    this.clearPinCallout();
    this.disposeObjectTree(this.arcsGroup);
    this.disposeObjectTree(this.scene);
    this.highlightMat.dispose();
    this.usedMat.dispose();
    this.plannedMat.dispose();
    this.conflictMat.dispose();
    this.filterMat.dispose();
    this.dimMat.dispose();
    this.pcbMesh = null;
    this.pinRefs = [];
    this.beacon = null;
    this.txLedMat = null;
    this.renderer.dispose();
    dom.remove();
  }
}
