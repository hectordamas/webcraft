// ==========================================
// WEBCRAFT - CORE GAME ENGINE (app.js)
// ==========================================

// --- 1. Procedural Noise Generator (Perlin Noise 2D) ---
const Noise = {
    p: new Uint8Array(512),
    initialized: false,
    
    init() {
        if (this.initialized) return;
        const permutation = Array.from({ length: 256 }, (_, i) => i);
        // Shuffle permutation using Fisher-Yates
        for (let i = 255; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const temp = permutation[i];
            permutation[i] = permutation[j];
            permutation[j] = temp;
        }
        // Duplicate to avoid wrap-around checks
        for (let i = 0; i < 256; i++) {
            this.p[i] = permutation[i];
            this.p[256 + i] = permutation[i];
        }
        this.initialized = true;
    },

    fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); },
    lerp(t, a, b) { return a + t * (b - a); },
    
    grad2D(hash, x, y) {
        // Dot product with 8 unit vectors
        const h = hash & 7;
        const u = h < 4 ? x : y;
        const v = h < 4 ? y : x;
        return ((h & 1) ? -u : u) + ((h & 2) ? -2.0 * v : 2.0 * v);
    },

    noise2D(x, y) {
        this.init();
        const X = Math.floor(x) & 255;
        const Y = Math.floor(y) & 255;
        x -= Math.floor(x);
        y -= Math.floor(y);
        const u = this.fade(x);
        const v = this.fade(y);

        const A = this.p[X] + Y;
        const B = this.p[X + 1] + Y;

        return this.lerp(v,
            this.lerp(u, this.grad2D(this.p[A], x, y), this.grad2D(this.p[B], x - 1, y)),
            this.lerp(u, this.grad2D(this.p[A + 1], x, y - 1), this.grad2D(this.p[B + 1], x - 1, y - 1))
        );
    }
};

// --- 2. Web Audio Sound Synthesis Engine ---
const SoundEngine = {
    ctx: null,
    volume: 0.5,

    init() {
        if (this.ctx) return;
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    },

    setVolume(value) {
        this.volume = Math.max(0, Math.min(1, value));
    },

    playStep() {
        this.init();
        if (!this.ctx || this.volume === 0) return;
        
        // Footstep sound: low frequency short noise pulse
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(70, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(10, this.ctx.currentTime + 0.08);

        gain.gain.setValueAtTime(this.volume * 0.15, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.08);

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.08);
    },

    playPlace() {
        this.init();
        if (!this.ctx || this.volume === 0) return;

        // Place sound: soft mid-pitch plop
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(140, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(70, this.ctx.currentTime + 0.1);

        gain.gain.setValueAtTime(this.volume * 0.35, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.1);

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.1);
    },

    playBreak() {
        this.init();
        if (!this.ctx || this.volume === 0) return;

        // Break sound: brief white noise explosion
        const bufferSize = this.ctx.sampleRate * 0.12;
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        const source = this.ctx.createBufferSource();
        source.buffer = buffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 350;
        filter.Q.value = 1.0;

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(this.volume * 0.45, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.12);

        source.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        source.start();
    }
};

// --- 3. Blocks & Procedural Pixel Texture Generator ---
const BLOCK_TYPES = {
    AIR: 0,
    GRASS: 1,
    DIRT: 2,
    STONE: 3,
    WOOD: 4,
    LEAVES: 5,
    SAND: 6,
    BRICK: 7,
    GLASS: 8,
    WATER: 9
};

const BLOCK_COLORS = {
    [BLOCK_TYPES.GRASS]: { top: '#55b53e', side: '#866043', bottom: '#735138' },
    [BLOCK_TYPES.DIRT]: { all: '#866043' },
    [BLOCK_TYPES.STONE]: { all: '#7a7a7a' },
    [BLOCK_TYPES.WOOD]: { top: '#c4ab80', side: '#6a4f32' },
    [BLOCK_TYPES.LEAVES]: { all: '#2b7d2f' },
    [BLOCK_TYPES.SAND]: { all: '#ebd197' },
    [BLOCK_TYPES.BRICK]: { all: '#b05a46' },
    [BLOCK_TYPES.GLASS]: { all: '#e1f5fe' },
    [BLOCK_TYPES.WATER]: { all: '#1565c0' }
};

// Returns a THREE.CanvasTexture of a pixelated grid simulating retro textures
function generatePixelTexture(blockType, faceName) {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    
    // Choose base color palette
    let baseColorStr = '#ffffff';
    let isLeaves = blockType === BLOCK_TYPES.LEAVES;
    let isGlass = blockType === BLOCK_TYPES.GLASS;
    let isWater = blockType === BLOCK_TYPES.WATER;

    // Resolve face color
    const colors = BLOCK_COLORS[blockType] || { all: '#ffffff' };
    if (colors.all) {
        baseColorStr = colors.all;
    } else {
        if (faceName === 'top') baseColorStr = colors.top;
        else if (faceName === 'bottom') baseColorStr = colors.bottom || colors.side;
        else baseColorStr = colors.side;
    }

    // Convert hex to rgb
    let r = parseInt(baseColorStr.substring(1, 3), 16);
    let g = parseInt(baseColorStr.substring(3, 5), 16);
    let b = parseInt(baseColorStr.substring(5, 7), 16);

    for (let x = 0; x < 16; x++) {
        for (let y = 0; y < 16; y++) {
            // Default solid drawing
            let pr = r, pg = g, pb = b, pa = 1.0;
            
            // Add subtle noise/shading pixel by pixel
            let noise = (Math.random() - 0.5) * 25;
            
            // Special texture drawing logic
            if (blockType === BLOCK_TYPES.GRASS && faceName === 'side') {
                // Side has grass hanging on top
                if (y < 4 || (y === 4 && x % 3 !== 0) || (y === 5 && x % 4 === 1)) {
                    // Grass color
                    pr = 85; pg = 181; pb = 62;
                    noise = (Math.random() - 0.5) * 15;
                } else {
                    // Dirt color
                    pr = 118; pg = 81; pb = 56;
                }
            } else if (blockType === BLOCK_TYPES.WOOD) {
                if (faceName === 'top') {
                    // Concentric tree rings
                    let centerD = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
                    if (Math.floor(centerD) % 3 === 0) {
                        pr -= 20; pg -= 15; pb -= 10;
                    }
                } else {
                    // Vertical bark stripes
                    if (x % 4 === 0 || x % 5 === 2) {
                        pr -= 25; pg -= 20; pb -= 15;
                    }
                }
            } else if (blockType === BLOCK_TYPES.BRICK) {
                // Bricks grid pattern
                if (y % 4 === 0 || (x % 8 === 0 && Math.floor(y / 4) % 2 === 0) || ((x + 4) % 8 === 0 && Math.floor(y / 4) % 2 !== 0)) {
                    // Mortar line (grayish)
                    pr = 200; pg = 200; pb = 200;
                    noise = 0;
                }
            } else if (isLeaves) {
                // Leaves: dynamic pixel transparency
                if (Math.random() < 0.18) {
                    pa = 0.0;
                } else {
                    noise = (Math.random() - 0.4) * 35;
                }
            } else if (isGlass) {
                // Glass: transparent with blue borders and reflection streaks
                let isEdge = (x === 0 || x === 15 || y === 0 || y === 15);
                let isGlare = (x + y === 12 || x + y === 13 || x + y === 20);
                if (isEdge) {
                    pr = 150; pg = 220; pb = 250; pa = 0.75;
                } else if (isGlare) {
                    pr = 255; pg = 255; pb = 255; pa = 0.85;
                } else {
                    pa = 0.12;
                }
                noise = 0;
            } else if (isWater) {
                // Water: semi-transparent blue with light patterns
                pa = 0.7;
                noise = (Math.random() - 0.5) * 15;
                if ((x + y) % 6 === 0) {
                    pr += 20; pg += 15; pb += 10; // shimmer
                }
            }

            // Apply noise
            pr = Math.max(0, Math.min(255, pr + noise));
            pg = Math.max(0, Math.min(255, pg + noise));
            pb = Math.max(0, Math.min(255, pb + noise));

            // Set pixel
            ctx.fillStyle = `rgba(${Math.floor(pr)},${Math.floor(pg)},${Math.floor(pb)},${pa})`;
            ctx.fillRect(x, y, 1, 1);
        }
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    return texture;
}

// Generate materials for a block type (6 faces: px, nx, py, ny, pz, nz)
function generateBlockMaterials(blockType) {
    if (blockType === BLOCK_TYPES.AIR) return null;

    const faces = ['side', 'side', 'top', 'bottom', 'side', 'side'];
    
    // Water, Glass, and Leaves are transparent
    const isTransparent = blockType === BLOCK_TYPES.WATER || blockType === BLOCK_TYPES.GLASS || blockType === BLOCK_TYPES.LEAVES;
    
    return faces.map(face => {
        const texture = generatePixelTexture(blockType, face);
        return new THREE.MeshStandardMaterial({
            map: texture,
            roughness: blockType === BLOCK_TYPES.GLASS || blockType === BLOCK_TYPES.WATER ? 0.1 : 0.85,
            metalness: 0.05,
            transparent: isTransparent,
            opacity: blockType === BLOCK_TYPES.WATER ? 0.75 : (blockType === BLOCK_TYPES.GLASS ? 0.9 : 1.0),
            side: THREE.DoubleSide,
            alphaTest: blockType === BLOCK_TYPES.LEAVES ? 0.1 : 0.0 // Cut leaves holes
        });
    });
}

// Pre-create material dictionary
const blockMaterialsCache = {};
function initBlockMaterials() {
    Object.values(BLOCK_TYPES).forEach(type => {
        if (type !== BLOCK_TYPES.AIR) {
            blockMaterialsCache[type] = generateBlockMaterials(type);
        }
    });
}

// --- 4. Game Setup & Global Configurations ---
let scene, camera, renderer, clock;
let controls;
let worldWidth = 32;
let worldHeight = 16;
let worldDepth = 32;
let worldData = [];
let worldMeshes = []; // 3D array storing Mesh references: [x][y][z]
const blockGeometry = new THREE.BoxGeometry(1, 1, 1);

// Physics & Player
const player = {
    position: new THREE.Vector3(16, 12, 16),
    velocity: new THREE.Vector3(0, 0, 0),
    width: 0.6,
    height: 1.8,
    eyeHeight: 1.6,
    isGrounded: false,
    flying: false,
    speed: 10,
    jumpForce: 11,
    gravity: 32,
    keys: { w: false, a: false, s: false, d: false, space: false, shift: false }
};

// Day/Night Cycle
let timeOfDay = 0.3; // 0 to 1 cycle (0.3 is late morning, 0.5 noon, 0.8 dusk, 0.0 night)
let timeCycleEnabled = true;
let sunLight, moonLight, ambientLight;
let sunSphere, moonSphere;

// Interaction
let raycaster, outlineBox;
let currentSelectedBlock = BLOCK_TYPES.GRASS;
let particles = [];

// Frame calculations
let lastFpsUpdate = 0;
let framesCount = 0;

// Cloud system
let cloudsGroup;
const cloudGridSize = 64;
const cloudHeight = 15;

// Initial State
let isPlaying = false;
let isPaused = false;

// --- 5. UI Elements ---
const canvasContainer = document.getElementById('canvas-container');
const hud = document.getElementById('hud');
const debugFps = document.getElementById('val-fps');
const debugPos = document.getElementById('val-pos');
const debugBlock = document.getElementById('val-block');
const debugGravity = document.getElementById('val-gravity');
const toast = document.getElementById('toast');

// Screen Overlays
const screenMainMenu = document.getElementById('main-menu');
const screenPause = document.getElementById('pause-screen');
const modalSettings = document.getElementById('modal-settings');
const modalControls = document.getElementById('modal-controls');

// Hotbar
const hotbarSlots = document.querySelectorAll('.hotbar-slot');

// Toast notification
function showToast(text, duration = 2000) {
    toast.textContent = text;
    toast.classList.add('visible');
    setTimeout(() => {
        toast.classList.remove('visible');
    }, duration);
}

// --- 6. Controls and Key Listeners ---
function initInputListeners() {
    document.addEventListener('keydown', (e) => {
        if (!isPlaying || isPaused) return;

        const key = e.key.toLowerCase();
        if (key === 'w' || e.code === 'KeyW') player.keys.w = true;
        if (key === 'a' || e.code === 'KeyA') player.keys.a = true;
        if (key === 's' || e.code === 'KeyS') player.keys.s = true;
        if (key === 'd' || e.code === 'KeyD') player.keys.d = true;
        if (e.code === 'Space') {
            player.keys.space = true;
        }
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') player.keys.shift = true;

        // F: Toggle Flying Mode
        if (key === 'f') {
            player.flying = !player.flying;
            player.velocity.set(0, 0, 0); // reset velocity
            debugGravity.textContent = player.flying ? "Desactivada (Vuelo)" : "Activa";
            showToast(player.flying ? "Modo Vuelo ACTIVADO" : "Modo Vuelo DESACTIVADO");
        }

        // 1 - 9: Hotbar select
        if (e.key >= '1' && e.key <= '9') {
            selectHotbarSlot(parseInt(e.key) - 1);
        }
    });

    document.addEventListener('keyup', (e) => {
        const key = e.key.toLowerCase();
        if (key === 'w' || e.code === 'KeyW') player.keys.w = false;
        if (key === 'a' || e.code === 'KeyA') player.keys.a = false;
        if (key === 's' || e.code === 'KeyS') player.keys.s = false;
        if (key === 'd' || e.code === 'KeyD') player.keys.d = false;
        if (e.code === 'Space') player.keys.space = false;
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') player.keys.shift = false;
    });

    // Mouse Scroll wheel: Hotbar select
    window.addEventListener('wheel', (e) => {
        if (!isPlaying || isPaused) return;
        
        // Find current active slot
        let activeIdx = 0;
        hotbarSlots.forEach((slot, i) => {
            if (slot.classList.contains('active')) activeIdx = i;
        });

        if (e.deltaY > 0) {
            activeIdx = (activeIdx + 1) % 9;
        } else {
            activeIdx = (activeIdx - 1 + 9) % 9;
        }
        selectHotbarSlot(activeIdx);
    });
}

function selectHotbarSlot(index) {
    hotbarSlots.forEach(slot => slot.classList.remove('active'));
    const slot = hotbarSlots[index];
    if (slot) {
        slot.classList.add('active');
        // Get block type mapped
        const blockName = slot.title;
        // Map slot indices to BLOCK_TYPES
        // 0: grass, 1: dirt, 2: stone, 3: wood, 4: leaves, 5: sand, 6: brick, 7: glass, 8: water
        const blockMap = [
            BLOCK_TYPES.GRASS,
            BLOCK_TYPES.DIRT,
            BLOCK_TYPES.STONE,
            BLOCK_TYPES.WOOD,
            BLOCK_TYPES.LEAVES,
            BLOCK_TYPES.SAND,
            BLOCK_TYPES.BRICK,
            BLOCK_TYPES.GLASS,
            BLOCK_TYPES.WATER
        ];
        currentSelectedBlock = blockMap[index];
    }
}

// Setup slot click bindings
hotbarSlots.forEach((slot, i) => {
    slot.addEventListener('mousedown', (e) => {
        selectHotbarSlot(i);
        e.stopPropagation();
    });
});

// --- 7. Main Menu, Pause & Modal Event Listeners ---
function initUIEvents() {
    // Play button
    document.getElementById('btn-play').addEventListener('click', () => {
        screenMainMenu.classList.add('hidden');
        hud.classList.remove('hidden');
        isPlaying = true;
        SoundEngine.init();
        
        // Request lock
        controls.lock();
    });

    // Pause UI controls
    document.getElementById('btn-resume').addEventListener('click', () => {
        controls.lock();
    });

    document.getElementById('btn-reset-world').addEventListener('click', () => {
        generateWorldData();
        buildWorldMeshes();
        respawnPlayer();
        controls.lock();
        showToast("Mundo Regenerado!");
    });

    // Modals in Main Menu
    document.getElementById('btn-show-settings').addEventListener('click', () => {
        modalSettings.classList.remove('hidden');
    });
    document.getElementById('btn-close-settings').addEventListener('click', () => {
        modalSettings.classList.add('hidden');
    });
    document.getElementById('btn-show-controls').addEventListener('click', () => {
        modalControls.classList.remove('hidden');
    });
    document.getElementById('btn-close-controls').addEventListener('click', () => {
        modalControls.classList.add('hidden');
    });

    // Modals in Pause Screen
    document.getElementById('btn-settings-pause').addEventListener('click', () => {
        modalSettings.classList.remove('hidden');
    });
    document.getElementById('btn-controls-pause').addEventListener('click', () => {
        modalControls.classList.remove('hidden');
    });

    // Modal acceptance
    document.getElementById('btn-save-settings').addEventListener('click', () => {
        // Read size
        const selectTerrain = document.getElementById('select-terrain');
        const sizeVal = parseInt(selectTerrain.value);
        if (sizeVal !== worldWidth) {
            worldWidth = sizeVal;
            worldDepth = sizeVal;
            generateWorldData();
            buildWorldMeshes();
            respawnPlayer();
        }

        // Read volume
        const volVal = parseInt(document.getElementById('range-volume').value);
        SoundEngine.setVolume(volVal / 100);

        // Read FOV
        const fovVal = parseInt(document.getElementById('range-fov').value);
        camera.fov = fovVal;
        camera.updateProjectionMatrix();

        // Read speed
        const speedVal = parseInt(document.getElementById('range-speed').value);
        player.speed = speedVal;

        // Read time of day
        const timeVal = document.getElementById('select-time').value;
        if (timeVal === 'day') {
            timeOfDay = 0.35;
            timeCycleEnabled = false;
        } else if (timeVal === 'night') {
            timeOfDay = 0.0;
            timeCycleEnabled = false;
        } else {
            timeCycleEnabled = true;
        }

        modalSettings.classList.add('hidden');
    });

    document.getElementById('btn-save-controls').addEventListener('click', () => {
        modalControls.classList.add('hidden');
    });

    // Live indicators in range inputs
    document.getElementById('range-volume').addEventListener('input', (e) => {
        document.getElementById('volume-val').textContent = e.target.value + "%";
    });
    document.getElementById('range-fov').addEventListener('input', (e) => {
        document.getElementById('fov-val').textContent = e.target.value + "°";
    });
    document.getElementById('range-speed').addEventListener('input', (e) => {
        document.getElementById('speed-val').textContent = e.target.value;
    });

    // PointerLock events
    document.addEventListener('pointerlockchange', () => {
        if (document.pointerLockElement === document.body) {
            isPaused = false;
            screenPause.classList.add('hidden');
            hud.classList.remove('hidden');
        } else {
            if (isPlaying) {
                isPaused = true;
                screenPause.classList.remove('hidden');
                hud.classList.add('hidden');
            }
        }
    });
}

// --- 8. Terrain & Voxel Math Engine ---

// Allocates block type array
function generateWorldData() {
    worldData = [];
    for (let x = 0; x < worldWidth; x++) {
        worldData[x] = [];
        for (let y = 0; y < worldHeight; y++) {
            worldData[x][y] = new Uint8Array(worldDepth);
        }
    }

    // Procedural terrain generation
    for (let x = 0; x < worldWidth; x++) {
        for (let z = 0; z < worldDepth; z++) {
            // Generate island fade out
            const dx = x - worldWidth / 2;
            const dz = z - worldDepth / 2;
            const distToCenter = Math.sqrt(dx * dx + dz * dz);
            const maxRadius = Math.min(worldWidth, worldDepth) / 2;
            
            // Island factor (1 at center, 0 at edge)
            const islandFactor = Math.max(0, 1 - (distToCenter / maxRadius));

            // Perlin height
            const n1 = Noise.noise2D(x * 0.06, z * 0.06) * 1.0;
            const n2 = Noise.noise2D(x * 0.15, z * 0.15) * 0.4;
            const heightVal = (n1 + n2) * 6 * islandFactor;

            const finalHeight = Math.floor(heightVal + 4); // base level of 4 blocks
            
            for (let y = 0; y < worldHeight; y++) {
                if (y < finalHeight) {
                    if (y === finalHeight - 1) {
                        // Shoreline/Sand biomes
                        if (y <= 4) {
                            worldData[x][y][z] = BLOCK_TYPES.SAND;
                        } else {
                            worldData[x][y][z] = BLOCK_TYPES.GRASS;
                        }
                    } else if (y > finalHeight - 4) {
                        worldData[x][y][z] = BLOCK_TYPES.DIRT;
                    } else {
                        worldData[x][y][z] = BLOCK_TYPES.STONE;
                    }
                } else if (y === 4 && worldData[x][y - 1][z] === BLOCK_TYPES.SAND) {
                    // Place water up to Y = 4 if empty shore
                    worldData[x][y][z] = BLOCK_TYPES.WATER;
                } else {
                    worldData[x][y][z] = BLOCK_TYPES.AIR;
                }
            }
        }
    }

    // Procedural Tree Generation
    for (let x = 2; x < worldWidth - 2; x++) {
        for (let z = 2; z < worldDepth - 2; z++) {
            // Generate height of surface
            let surfaceY = -1;
            for (let y = worldHeight - 1; y >= 0; y--) {
                if (worldData[x][y][z] !== BLOCK_TYPES.AIR && worldData[x][y][z] !== BLOCK_TYPES.WATER) {
                    surfaceY = y;
                    break;
                }
            }

            // Only grow trees on Grass above water level
            if (surfaceY >= 5 && worldData[x][surfaceY][z] === BLOCK_TYPES.GRASS) {
                // Growth chance
                if (Math.random() < 0.02) {
                    const trunkHeight = 3 + Math.floor(Math.random() * 2);
                    
                    // trunk
                    for (let ty = 1; ty <= trunkHeight; ty++) {
                        worldData[x][surfaceY + ty][z] = BLOCK_TYPES.WOOD;
                    }

                    // foliage (leaves)
                    const foliageTopY = surfaceY + trunkHeight;
                    for (let ly = -1; ly <= 2; ly++) {
                        const radius = ly <= 0 ? 2 : (ly === 1 ? 1 : 0);
                        const targetY = foliageTopY + ly;
                        
                        if (targetY >= worldHeight) continue;

                        for (let lx = -radius; lx <= radius; lx++) {
                            for (let lz = -radius; lz <= radius; lz++) {
                                // Do not overwrite trunk wood
                                if (lx === 0 && lz === 0 && ly <= 0) continue;
                                
                                // Leaf placement
                                const px = x + lx;
                                const pz = z + lz;
                                if (px >= 0 && px < worldWidth && pz >= 0 && pz < worldDepth) {
                                    // Don't overwrite trunk wood
                                    if (worldData[px][targetY][pz] === BLOCK_TYPES.AIR) {
                                        worldData[px][targetY][pz] = BLOCK_TYPES.LEAVES;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

// Determines if block coordinate is within bounds and is solid (collidable)
function isBlockSolid(x, y, z) {
    if (x < 0 || x >= worldWidth || z < 0 || z >= worldDepth) return true; // solid boundary
    if (y < 0) return true; // void limit
    if (y >= worldHeight) return false; // sky limits
    
    const block = worldData[x][y][z];
    // Water is non-solid (swimmable)
    return block !== BLOCK_TYPES.AIR && block !== BLOCK_TYPES.WATER;
}

// Determins if a block has any exposed face (so it needs a 3D Mesh rendering)
function isBlockExposed(x, y, z) {
    const block = worldData[x][y][z];
    if (block === BLOCK_TYPES.AIR) return false;

    // Check 6 adjacent neighbors. If any is air or water (or glass for non-glass blocks), it's exposed
    const directions = [
        [1, 0, 0], [-1, 0, 0],
        [0, 1, 0], [0, -1, 0],
        [0, 0, 1], [0, 0, -1]
    ];

    for (let d of directions) {
        const nx = x + d[0];
        const ny = y + d[1];
        const nz = z + d[2];

        // Boundary faces are always exposed
        if (nx < 0 || nx >= worldWidth || ny < 0 || ny >= worldHeight || nz < 0 || nz >= worldDepth) {
            return true;
        }

        const neighbor = worldData[nx][ny][nz];
        if (neighbor === BLOCK_TYPES.AIR || neighbor === BLOCK_TYPES.WATER) {
            return true;
        }

        // Special: opaque blocks adjacent to glass/leaves should render
        if (block !== BLOCK_TYPES.GLASS && neighbor === BLOCK_TYPES.GLASS) {
            return true;
        }
        if (block !== BLOCK_TYPES.LEAVES && neighbor === BLOCK_TYPES.LEAVES) {
            return true;
        }
    }
    return false;
}

// Clears and builds THREE.Mesh items based on active exposed world coordinates
function buildWorldMeshes() {
    // Clear all existing block meshes in scene
    for (let x = 0; x < worldMeshes.length; x++) {
        for (let y = 0; y < worldMeshes[x].length; y++) {
            for (let z = 0; z < worldMeshes[x][y].length; z++) {
                if (worldMeshes[x][y][z]) {
                    scene.remove(worldMeshes[x][y][z]);
                }
            }
        }
    }

    // Allocates mesh references
    worldMeshes = [];
    for (let x = 0; x < worldWidth; x++) {
        worldMeshes[x] = [];
        for (let y = 0; y < worldHeight; y++) {
            worldMeshes[x][y] = new Array(worldDepth).fill(null);
        }
    }

    // Build visible block meshes
    for (let x = 0; x < worldWidth; x++) {
        for (let y = 0; y < worldHeight; y++) {
            for (let z = 0; z < worldDepth; z++) {
                updateBlockMesh(x, y, z);
            }
        }
    }
}

// Instantiates or destroys a single block's mesh depending on visibility/type
function updateBlockMesh(x, y, z) {
    // Destroy existing
    if (worldMeshes[x] && worldMeshes[x][y] && worldMeshes[x][y][z]) {
        scene.remove(worldMeshes[x][y][z]);
        worldMeshes[x][y][z] = null;
    }

    const block = worldData[x][y][z];
    if (block === BLOCK_TYPES.AIR) return;

    // Only create mesh if block is exposed
    if (isBlockExposed(x, y, z)) {
        const material = blockMaterialsCache[block];
        const mesh = new THREE.Mesh(blockGeometry, material);
        mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
        mesh.castShadow = (block !== BLOCK_TYPES.WATER && block !== BLOCK_TYPES.GLASS);
        mesh.receiveShadow = true;
        
        // Custom properties for raycasting identifier
        mesh.userData = { voxelCoord: { x, y, z }, blockType: block };
        
        scene.add(mesh);
        worldMeshes[x][y][z] = mesh;
    }
}

// Triggers adjacent updates (e.g. when placing/breaking changes neighborhood visibility)
function updateBlockAndNeighbors(x, y, z) {
    updateBlockMesh(x, y, z);
    
    const directions = [
        [1, 0, 0], [-1, 0, 0],
        [0, 1, 0], [0, -1, 0],
        [0, 0, 1], [0, 0, -1]
    ];
    
    for (let d of directions) {
        const nx = x + d[0];
        const ny = y + d[1];
        const nz = z + d[2];
        if (nx >= 0 && nx < worldWidth && ny >= 0 && ny < worldHeight && nz >= 0 && nz < worldDepth) {
            updateBlockMesh(nx, ny, nz);
        }
    }
}

// Respawns player at middle-top of the island safely
function respawnPlayer() {
    const midX = Math.floor(worldWidth / 2);
    const midZ = Math.floor(worldDepth / 2);
    let topY = worldHeight - 1;
    
    // Scan down for solid ground
    while (topY > 0 && !isBlockSolid(midX, topY, midZ)) {
        topY--;
    }
    
    player.position.set(midX + 0.5, topY + 1.2, midZ + 0.5);
    player.velocity.set(0, 0, 0);
    player.isGrounded = true;
    player.flying = false;
    debugGravity.textContent = "Activa";
    if (camera) {
        camera.position.copy(player.position).y += player.eyeHeight;
    }
}

// --- 9. AABB Collision Engine ---
function checkPlayerCollisions(pos, width, height) {
    const minX = pos.x - width / 2;
    const maxX = pos.x + width / 2;
    const minY = pos.y;
    const maxY = pos.y + height;
    const minZ = pos.z - width / 2;
    const maxZ = pos.z + width / 2;

    const startX = Math.floor(minX);
    const endX = Math.floor(maxX);
    const startY = Math.floor(minY);
    const endY = Math.floor(maxY);
    const startZ = Math.floor(minZ);
    const endZ = Math.floor(maxZ);

    for (let x = startX; x <= endX; x++) {
        for (let y = startY; y <= endY; y++) {
            for (let z = startZ; z <= endZ; z++) {
                if (isBlockSolid(x, y, z)) {
                    return true;
                }
            }
        }
    }
    return false;
}

// Axis-Separated AABB physics calculation
function updatePlayerPhysics(dt) {
    // 1. Gravity and Vertical Movement
    if (player.flying) {
        let flyDir = 0;
        if (player.keys.space) flyDir += 1;
        if (player.keys.shift) flyDir -= 1;
        player.velocity.y = flyDir * player.speed;
    } else {
        // Apply normal gravity
        player.velocity.y -= player.gravity * dt;
        // Terminate velocity cap to avoid clip
        player.velocity.y = Math.max(-40, player.velocity.y);
    }

    // 2. Horizontal Movement Direction relative to Camera Yaw
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    camDir.y = 0;
    camDir.normalize();

    const camRight = new THREE.Vector3();
    camRight.crossVectors(camDir, camera.up).normalize();

    const moveVector = new THREE.Vector3();
    if (player.keys.w) moveVector.add(camDir);
    if (player.keys.s) moveVector.sub(camDir);
    if (player.keys.d) moveVector.add(camRight);
    if (player.keys.a) moveVector.sub(camRight);
    moveVector.normalize();

    // Set horizontal velocities
    player.velocity.x = moveVector.x * player.speed;
    player.velocity.z = moveVector.z * player.speed;

    // Jump
    if (player.keys.space && player.isGrounded && !player.flying) {
        player.velocity.y = player.jumpForce;
        player.isGrounded = false;
    }

    // 3. Move along X axis & Check Collisions
    player.position.x += player.velocity.x * dt;
    if (checkPlayerCollisions(player.position, player.width, player.height)) {
        player.position.x -= player.velocity.x * dt;
        player.velocity.x = 0;
    }

    // 4. Move along Z axis & Check Collisions
    player.position.z += player.velocity.z * dt;
    if (checkPlayerCollisions(player.position, player.width, player.height)) {
        player.position.z -= player.velocity.z * dt;
        player.velocity.z = 0;
    }

    // 5. Move along Y axis & Check Collisions
    player.position.y += player.velocity.y * dt;
    const verticalCollided = checkPlayerCollisions(player.position, player.width, player.height);
    
    if (verticalCollided) {
        player.position.y -= player.velocity.y * dt;
        if (player.velocity.y < 0) {
            player.isGrounded = true;
        }
        player.velocity.y = 0;
    } else {
        if (!player.flying) {
            player.isGrounded = false;
        }
    }

    // 6. Void fall boundaries
    if (player.position.y < -15) {
        respawnPlayer();
        showToast("¡Te caíste al vacío!");
    }

    // 7. Sync camera position to player head level
    camera.position.copy(player.position);
    camera.position.y += player.eyeHeight;

    // Footstep Sound logic
    // Checks horizontal displacement, triggers step sound if grounded
    const horizontalSpeed = Math.sqrt(player.velocity.x * player.velocity.x + player.velocity.z * player.velocity.z);
    if (player.isGrounded && horizontalSpeed > 0.1 && Math.random() < 0.08) {
        SoundEngine.playStep();
    }
}

// Helper: check if targeted coordinate overlaps player bounding box
function overlapsPlayer(bx, by, bz) {
    const minX = player.position.x - player.width / 2;
    const maxX = player.position.x + player.width / 2;
    const minY = player.position.y;
    const maxY = player.position.y + player.height;
    const minZ = player.position.z - player.width / 2;
    const maxZ = player.position.z + player.width / 2;

    // Intersection check: player range vs block cube bounds
    return !(maxX <= bx || minX >= bx + 1 ||
             maxY <= by || minY >= by + 1 ||
             maxZ <= bz || minZ >= bz + 1);
}

// --- 10. Particle System Engine ---
function createBlockBreakParticles(x, y, z, blockType) {
    const colors = BLOCK_COLORS[blockType] || { all: '#888888' };
    const colorStr = colors.all || colors.top || '#888888';
    
    // Instantiate 12 debris particles
    const particleGeometry = new THREE.BoxGeometry(0.12, 0.12, 0.12);
    const particleMaterial = new THREE.MeshBasicMaterial({ color: colorStr });

    for (let i = 0; i < 12; i++) {
        const mesh = new THREE.Mesh(particleGeometry, particleMaterial);
        mesh.position.set(
            x + 0.3 + Math.random() * 0.4,
            y + 0.3 + Math.random() * 0.4,
            z + 0.3 + Math.random() * 0.4
        );

        // Velocity vector
        const vel = new THREE.Vector3(
            (Math.random() - 0.5) * 6,
            Math.random() * 6 + 2,
            (Math.random() - 0.5) * 6
        );

        scene.add(mesh);
        particles.push({
            mesh: mesh,
            velocity: vel,
            life: 1.0, // scale out over time
            decay: 2.0 + Math.random() * 2.0
        });
    }
}

function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= p.decay * dt;

        if (p.life <= 0) {
            scene.remove(p.mesh);
            p.mesh.geometry.dispose();
            p.mesh.material.dispose();
            particles.splice(i, 1);
        } else {
            // Apply gravity
            p.velocity.y -= 12 * dt;
            // Move mesh
            p.mesh.position.addScaledVector(p.velocity, dt);
            // Shrink mesh
            p.mesh.scale.set(p.life, p.life, p.life);
        }
    }
}

// --- 11. Day/Night sky & light cycle animation ---
function initLighting() {
    ambientLight = new THREE.AmbientLight(0xffffff, 0.3);
    scene.add(ambientLight);

    // Sun light (directional)
    sunLight = new THREE.DirectionalLight(0xffffff, 0.85);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 0.5;
    sunLight.shadow.camera.far = 60;
    
    // Fit shadows mapping to map size
    const d = 30;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    scene.add(sunLight);

    // Moon light
    moonLight = new THREE.DirectionalLight(0x78909c, 0.25);
    moonLight.castShadow = true;
    moonLight.shadow.mapSize.width = 512;
    moonLight.shadow.mapSize.height = 512;
    scene.add(moonLight);

    // Add sun and moon visual spheres (unlit)
    const sunGeom = new THREE.BoxGeometry(3, 3, 3);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff9c4 });
    sunSphere = new THREE.Mesh(sunGeom, sunMat);
    scene.add(sunSphere);

    const moonGeom = new THREE.BoxGeometry(2, 2, 2);
    const moonMat = new THREE.MeshBasicMaterial({ color: 0xe0e0e0 });
    moonSphere = new THREE.Mesh(moonGeom, moonMat);
    scene.add(moonSphere);
}

function updateLightingCycle(dt) {
    if (timeCycleEnabled) {
        timeOfDay = (timeOfDay + dt * 0.005) % 1.0; // complete cycle in ~200 seconds
    }

    // Solar angle in radians
    const angle = timeOfDay * Math.PI * 2;

    // Sun positions
    const sunX = Math.cos(angle) * 35 + (worldWidth / 2);
    const sunY = Math.sin(angle) * 35;
    const sunZ = Math.sin(angle * 0.2) * 5 + (worldDepth / 2);
    
    sunLight.position.set(sunX, sunY, sunZ);
    sunLight.target.position.set(worldWidth / 2, 5, worldDepth / 2);
    sunSphere.position.set(sunX, sunY, sunZ);

    // Moon position is exact opposite
    const moonAngle = angle + Math.PI;
    const moonX = Math.cos(moonAngle) * 35 + (worldWidth / 2);
    const moonY = Math.sin(moonAngle) * 35;
    const moonZ = Math.sin(moonAngle * 0.2) * 5 + (worldDepth / 2);

    moonLight.position.set(moonX, moonY, moonZ);
    moonLight.target.position.set(worldWidth / 2, 5, worldDepth / 2);
    moonSphere.position.set(moonX, moonY, moonZ);

    // Interpolate ambient color and sky color depending on Sun's Y coordinate
    // Sun Y reaches from -35 to 35.
    const normalizedY = sunY / 35; // ranges -1 to 1

    let skyColor, ambientIntensity, sunIntensity;

    if (normalizedY > 0.1) {
        // Daytime (Sun is up)
        const factor = Math.min(1.0, (normalizedY - 0.1) / 0.4); // fade between 0 and 1
        
        // Noon sky color: bright blue-sky (#80bfff)
        // Sunrise sky color: pink-orange (#ffab91)
        const noonSky = new THREE.Color(0x73b9ff);
        const sunriseSky = new THREE.Color(0xf68b6c);
        skyColor = sunriseSky.clone().lerp(noonSky, factor);

        ambientIntensity = THREE.MathUtils.lerp(0.35, 0.7, factor);
        sunIntensity = THREE.MathUtils.lerp(0.1, 0.95, factor);
        
        sunLight.visible = true;
        moonLight.visible = false;
        
        sunLight.intensity = sunIntensity;
    } else if (normalizedY < -0.1) {
        // Nighttime (Moon is up)
        const factor = Math.min(1.0, (-normalizedY - 0.1) / 0.4);
        
        const nightSky = new THREE.Color(0x070b12);
        const sunsetSky = new THREE.Color(0x3e2723); // dark red/brown
        skyColor = sunsetSky.clone().lerp(nightSky, factor);

        ambientIntensity = THREE.MathUtils.lerp(0.25, 0.15, factor);
        
        sunLight.visible = false;
        moonLight.visible = true;
        moonLight.intensity = 0.25;
    } else {
        // Dusk/Dawn transitioning state (-0.1 to 0.1)
        const factor = (normalizedY + 0.1) / 0.2; // 0 (night) to 1 (day)
        
        const sunsetSky = new THREE.Color(0xe65100); // deep orange
        const noonSky = new THREE.Color(0xf68b6c);
        skyColor = sunsetSky.clone().lerp(noonSky, factor);

        ambientIntensity = THREE.MathUtils.lerp(0.2, 0.35, factor);
        
        sunLight.visible = true;
        sunLight.intensity = 0.1;
        moonLight.visible = false;
    }

    renderer.setClearColor(skyColor);
    scene.fog.color.copy(skyColor);
    ambientLight.intensity = ambientIntensity;
}

// --- 12. Dynamic Voxel Cloud Layer ---
function initClouds() {
    cloudsGroup = new THREE.Group();
    
    // Create 15 clouds blocks
    const cloudGeom = new THREE.BoxGeometry(6, 0.8, 12);
    const cloudMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide
    });

    for (let i = 0; i < 15; i++) {
        const cloud = new THREE.Mesh(cloudGeom, cloudMat);
        cloud.position.set(
            (Math.random() - 0.5) * 80 + (worldWidth / 2),
            cloudHeight + (Math.random() - 0.5) * 2,
            (Math.random() - 0.5) * 80 + (worldDepth / 2)
        );
        // Custom movement speed
        cloud.userData = { speed: Math.random() * 0.5 + 0.3 };
        cloudsGroup.add(cloud);
    }
    
    scene.add(cloudsGroup);
}

function updateClouds(dt) {
    cloudsGroup.children.forEach(cloud => {
        // Move cloud slow along X
        cloud.position.x += cloud.userData.speed * dt;

        // Wrap around boundaries
        const bounds = 60;
        if (cloud.position.x > (worldWidth / 2) + bounds) {
            cloud.position.x = (worldWidth / 2) - bounds;
            cloud.position.z = (Math.random() - 0.5) * 80 + (worldDepth / 2);
        }
    });
}

// --- 13. Raycasting, Selection and Interactive Building ---
function initInteraction() {
    // Selection outline box
    const outlineGeom = new THREE.BoxGeometry(1.02, 1.02, 1.02);
    const outlineEdges = new THREE.EdgesGeometry(outlineGeom);
    const outlineMat = new THREE.LineBasicMaterial({ color: 0x000000, linewidth: 2 });
    outlineBox = new THREE.LineSegments(outlineEdges, outlineMat);
    outlineBox.visible = false;
    scene.add(outlineBox);

    raycaster = new THREE.Raycaster();
    raycaster.far = 7.5; // Player mining reach (7.5 blocks)

    // Raycast click bindings (Mouse button triggers)
    document.body.addEventListener('mousedown', (e) => {
        if (!isPlaying || isPaused) return;

        // Verify raycast targeting
        const intersections = performRaycast();
        if (intersections.length === 0) return;

        const hit = intersections[0];
        const coord = hit.object.userData.voxelCoord;
        if (!coord) return;

        if (e.button === 0) {
            // LEFT CLICK: Break Block
            const blockType = worldData[coord.x][coord.y][coord.z];
            
            // Cannot break borders or bedrock or water directly (water has no mesh in caching)
            if (blockType !== BLOCK_TYPES.AIR) {
                // Break block!
                worldData[coord.x][coord.y][coord.z] = BLOCK_TYPES.AIR;
                
                // Audio crunch
                SoundEngine.playBreak();

                // Spark particle debris
                createBlockBreakParticles(coord.x, coord.y, coord.z, blockType);

                // Update rendering
                updateBlockAndNeighbors(coord.x, coord.y, coord.z);
            }
        } 
        else if (e.button === 2) {
            // RIGHT CLICK: Place Block
            // Determine place block coordinate using face normal vectors
            const normal = hit.face.normal;
            const px = coord.x + normal.x;
            const py = coord.y + normal.y;
            const pz = coord.z + normal.z;

            // Bound validation
            if (px >= 0 && px < worldWidth && py >= 0 && py < worldHeight && pz >= 0 && pz < worldDepth) {
                // Prevent placing block inside player's body
                if (overlapsPlayer(px, py, pz)) {
                    showToast("No puedes colocar un bloque ahí");
                    return;
                }

                // Place block!
                worldData[px][py][pz] = currentSelectedBlock;
                
                // Sound
                SoundEngine.playPlace();

                // Render
                updateBlockAndNeighbors(px, py, pz);
            }
        }
    });

    // Disable right click context menu in game window
    document.addEventListener('contextmenu', e => e.preventDefault());
}

function performRaycast() {
    // Screen center raycast
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    
    // Select only block meshes in scene
    const meshes = [];
    for (let x = 0; x < worldWidth; x++) {
        for (let y = 0; y < worldHeight; y++) {
            for (let z = 0; z < worldDepth; z++) {
                if (worldMeshes[x] && worldMeshes[x][y] && worldMeshes[x][y][z]) {
                    meshes.push(worldMeshes[x][y][z]);
                }
            }
        }
    }

    return raycaster.intersectObjects(meshes);
}

function updateInteraction() {
    if (!isPlaying || isPaused) {
        outlineBox.visible = false;
        debugBlock.textContent = "Ninguno";
        return;
    }

    const intersections = performRaycast();
    if (intersections.length > 0) {
        const hit = intersections[0];
        const coord = hit.object.userData.voxelCoord;
        const type = hit.object.userData.blockType;

        if (coord) {
            // Move highlight outline over target block coordinate
            outlineBox.position.set(coord.x + 0.5, coord.y + 0.5, coord.z + 0.5);
            outlineBox.visible = true;

            // Debug block naming translation
            const blockNames = {
                [BLOCK_TYPES.GRASS]: "Césped",
                [BLOCK_TYPES.DIRT]: "Tierra",
                [BLOCK_TYPES.STONE]: "Piedra",
                [BLOCK_TYPES.WOOD]: "Madera",
                [BLOCK_TYPES.LEAVES]: "Hojas",
                [BLOCK_TYPES.SAND]: "Arena",
                [BLOCK_TYPES.BRICK]: "Ladrillo",
                [BLOCK_TYPES.GLASS]: "Cristal",
                [BLOCK_TYPES.WATER]: "Agua"
            };
            debugBlock.textContent = `${blockNames[type] || "Desconocido"} (X:${coord.x}, Y:${coord.y}, Z:${coord.z})`;
            return;
        }
    }

    outlineBox.visible = false;
    debugBlock.textContent = "Ninguno";
}

// --- 14. Init Engine Elements ---
function init() {
    // Math/Permutations seed
    Noise.init();

    // Scene
    scene = new THREE.Scene();
    
    // Fog matching daytime colors initially
    scene.fog = new THREE.FogExp2(0x73b9ff, 0.025);

    // Camera
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);

    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    canvasContainer.appendChild(renderer.domElement);

    // Clock
    clock = new THREE.Clock();

    // Controls setup
    controls = new THREE.PointerLockControls(camera, document.body);
    scene.add(controls.getObject());

    // Generate procedural block cache materials
    initBlockMaterials();

    // Init components
    initLighting();
    initClouds();
    initInteraction();
    initInputListeners();
    initUIEvents();

    // Build World Initially
    generateWorldData();
    buildWorldMeshes();
    respawnPlayer();

    // Handle Window resizing
    window.addEventListener('resize', onWindowResize);
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

// --- 15. The Main Animation & Loop ---
function animate() {
    requestAnimationFrame(animate);

    const deltaTime = clock.getDelta();
    
    // Track stats
    framesCount++;
    const now = performance.now();
    if (now - lastFpsUpdate >= 1000) {
        debugFps.textContent = framesCount;
        framesCount = 0;
        lastFpsUpdate = now;
    }

    if (isPlaying && !isPaused) {
        // 1. Process player physics and movements
        updatePlayerPhysics(deltaTime);

        // 2. Animate sky/lighting cycles
        updateLightingCycle(deltaTime);

        // 3. Move clouds
        updateClouds(deltaTime);

        // 4. Update breaking particles
        updateParticles(deltaTime);

        // 5. Target selection highlights
        updateInteraction();

        // Write coordinates to debug panel
        debugPos.textContent = `X: ${player.position.x.toFixed(1)}, Y: ${player.position.y.toFixed(1)}, Z: ${player.position.z.toFixed(1)}`;
    }

    // Render 3D Frame
    renderer.render(scene, camera);
}

// --- Initialize when window is loaded ---
window.onload = () => {
    init();
    animate();
    // Default slot highlight
    selectHotbarSlot(0);
};
