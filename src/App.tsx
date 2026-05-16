/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Trophy, 
  Play, 
  RotateCcw, 
  Gamepad2, 
  ChevronUp, 
  ChevronDown, 
  ChevronLeft, 
  ChevronRight,
  Zap,
  Star,
  Settings,
  Volume2,
  VolumeX,
  Target
} from 'lucide-react';

// --- Constants ---
const GRID_SIZE = 20;
const INITIAL_SNAKE = [
  { x: 10, y: 10 },
  { x: 10, y: 11 },
  { x: 10, y: 12 },
];
const BASE_SPEED = 150;
const MIN_SPEED = 50;
const SPEED_INCREMENT = 2;

type Point = { x: number; y: number };
type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
type GameState = 'START' | 'PLAYING' | 'PAUSED' | 'GAMEOVER';
type FoodType = 'NORMAL' | 'SPEED' | 'SHRINK' | 'BONUS';

interface Food extends Point {
  type: FoodType;
  expires?: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

// --- Sound Engine ---
class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled: boolean = true;

  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
  }

  toggle(val: boolean) {
    this.enabled = val;
  }

  playEat() {
    if (!this.enabled || !this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, this.ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.1, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.1);
  }

  playPowerUp() {
    if (!this.enabled || !this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(220, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, this.ctx.currentTime + 0.3);
    gain.gain.setValueAtTime(0.05, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.3);
  }

  playGameOver() {
    if (!this.enabled || !this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, this.ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(20, this.ctx.currentTime + 0.5);
    gain.gain.setValueAtTime(0.1, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.01, this.ctx.currentTime + 0.5);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.5);
  }
}

const sounds = new SoundEngine();

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<GameState>('START');
  const [snake, setSnake] = useState<Point[]>(INITIAL_SNAKE);
  const [direction, setDirection] = useState<Direction>('UP');
  const [nextDirection, setNextDirection] = useState<Direction>('UP');
  const [food, setFood] = useState<Food | null>(null);
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(0);
  const [level, setLevel] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [particles, setParticles] = useState<Particle[]>([]);
  const [isTurbo, setIsTurbo] = useState(false);
  const turboTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [skin, setSkin] = useState<string>('#2dd4bf'); // Teal as default

  const gameLoopRef = useRef<number>();
  const lastTimeRef = useRef<number>(0);
  const moveTimerRef = useRef<number>(0);

  const skins = [
    { name: 'Teal', color: '#2dd4bf' },
    { name: 'Cyan', color: '#22d3ee' },
    { name: 'Lime', color: '#a3e635' },
    { name: 'Amber', color: '#fbbf24' },
    { name: 'Rose', color: '#fb7185' }
  ];

  // Load High Score
  useEffect(() => {
    const saved = localStorage.getItem('neon-snake-highscore');
    if (saved) setHighScore(parseInt(saved));
  }, []);

  // Update High Score
  useEffect(() => {
    if (score > highScore) {
      setHighScore(score);
      localStorage.setItem('neon-snake-highscore', score.toString());
    }
  }, [score, highScore]);

  const generateFood = useCallback((currentSnake: Point[]): Food => {
    let newFood: Point;
    while (true) {
      newFood = {
        x: Math.floor(Math.random() * GRID_SIZE),
        y: Math.floor(Math.random() * GRID_SIZE),
      };
      if (!currentSnake.some(s => s.x === newFood.x && s.y === newFood.y)) break;
    }

    const rand = Math.random();
    let type: FoodType = 'NORMAL';
    if (rand > 0.95) type = 'BONUS';
    else if (rand > 0.90) type = 'SPEED';
    else if (rand > 0.85) type = 'SHRINK';

    return { ...newFood, type };
  }, []);

  const createParticles = (x: number, y: number, color: string) => {
    const newParticles: Particle[] = [];
    for (let i = 0; i < 15; i++) {
      newParticles.push({
        x: (x + 0.5) * (canvasRef.current?.width! / (GRID_SIZE * (window.devicePixelRatio || 1))),
        y: (y + 0.5) * (canvasRef.current?.height! / (GRID_SIZE * (window.devicePixelRatio || 1))),
        vx: (Math.random() - 0.5) * 5,
        vy: (Math.random() - 0.5) * 5,
        life: 1,
        color
      });
    }
    setParticles(prev => [...prev, ...newParticles]);
  };

  const startGame = () => {
    sounds.init();
    setSnake(INITIAL_SNAKE);
    setDirection('UP');
    setNextDirection('UP');
    setScore(0);
    setLevel(1);
    setIsTurbo(false);
    setGameState('PLAYING');
    setFood(generateFood(INITIAL_SNAKE));
    lastTimeRef.current = performance.now();
    moveTimerRef.current = 0;
  };

  const gameOver = () => {
    sounds.playGameOver();
    setGameState('GAMEOVER');
    if (turboTimeoutRef.current) clearTimeout(turboTimeoutRef.current);
    setIsTurbo(false);
  };

  // Input Handling
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (gameState !== 'PLAYING') return;

      const key = e.key.toLowerCase();
      if ((key === 'arrowup' || key === 'w') && direction !== 'DOWN') setNextDirection('UP');
      if ((key === 'arrowdown' || key === 's') && direction !== 'UP') setNextDirection('DOWN');
      if ((key === 'arrowleft' || key === 'a') && direction !== 'RIGHT') setNextDirection('LEFT');
      if ((key === 'arrowright' || key === 'd') && direction !== 'LEFT') setNextDirection('RIGHT');
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [direction, gameState]);

  const activateTurbo = () => {
    setIsTurbo(true);
    sounds.playPowerUp();
    if (turboTimeoutRef.current) clearTimeout(turboTimeoutRef.current);
    turboTimeoutRef.current = setTimeout(() => setIsTurbo(false), 5000);
  };

  const moveSnake = useCallback(() => {
    setSnake(prev => {
      const head = prev[0];
      const newHead = { ...head };
      const currentDir = nextDirection;
      setDirection(currentDir);

      if (currentDir === 'UP') newHead.y -= 1;
      if (currentDir === 'DOWN') newHead.y += 1;
      if (currentDir === 'LEFT') newHead.x -= 1;
      if (currentDir === 'RIGHT') newHead.x += 1;

      // Wall Collision or Self Collision
      if (
        newHead.x < 0 || newHead.x >= GRID_SIZE ||
        newHead.y < 0 || newHead.y >= GRID_SIZE ||
        prev.some((s, idx) => idx !== 0 && s.x === newHead.x && s.y === newHead.y)
      ) {
        gameOver();
        return prev;
      }

      const newSnake = [newHead, ...prev];

      // Food Collision
      if (food && newHead.x === food.x && newHead.y === food.y) {
        let points = 10;
        
        if (food.type === 'BONUS') {
          points = 50;
          sounds.playPowerUp();
          createParticles(food.x, food.y, '#f97316');
        } else if (food.type === 'SPEED') {
          activateTurbo();
          createParticles(food.x, food.y, '#3b82f6');
        } else if (food.type === 'SHRINK') {
          sounds.playPowerUp();
          createParticles(food.x, food.y, '#a855f7');
        } else {
          sounds.playEat();
          createParticles(food.x, food.y, '#22c55e');
        }
        
        setScore(s => s + points);
        setFood(generateFood(newSnake));
        
        if (food.type === 'SHRINK') {
          if (newSnake.length > 3) newSnake.pop();
          if (newSnake.length > 3) newSnake.pop(); 
        }
      } else {
        newSnake.pop();
      }

      return newSnake;
    });
  }, [nextDirection, food, generateFood]);

  // Main Drawing Loop
  const draw = useCallback((ctx: CanvasRenderingContext2D, time: number) => {
    const deltaTime = time - lastTimeRef.current;
    lastTimeRef.current = time;

    let currentSpeed = Math.max(MIN_SPEED, BASE_SPEED - (score / 10) * SPEED_INCREMENT);
    if (isTurbo) currentSpeed /= 2; // Move twice as fast

    moveTimerRef.current += deltaTime;

    if (moveTimerRef.current > currentSpeed && gameState === 'PLAYING') {
      moveSnake();
      moveTimerRef.current = 0;
    }

    // Clear background
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    // Draw Grid (Subtle)
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.4)';
    ctx.lineWidth = 1;
    const cellSize = (ctx.canvas.width / (window.devicePixelRatio || 1)) / GRID_SIZE;
    for (let i = 0; i <= GRID_SIZE; i++) {
        const pos = i * cellSize;
        ctx.beginPath();
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, ctx.canvas.height / (window.devicePixelRatio || 1));
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, pos);
        ctx.lineTo(ctx.canvas.width / (window.devicePixelRatio || 1), pos);
        ctx.stroke();
    }

    // Draw Particles
    setParticles(prev => prev.filter(p => p.life > 0).map(p => {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.life;
      ctx.fillRect(p.x, p.y, 2, 2);
      ctx.globalAlpha = 1;
      return { ...p, x: p.x + p.vx, y: p.y + p.vy, life: p.life - 0.03 };
    }));

    // Draw Food
    if (food) {
      const fx = food.x * cellSize + cellSize / 2;
      const fy = food.y * cellSize + cellSize / 2;
      const radius = cellSize / 3;
      
      ctx.beginPath();
      ctx.arc(fx, fy, radius + Math.sin(time / 150) * 2, 0, Math.PI * 2);
      
      let color = '#22c55e';
      if (food.type === 'SPEED') color = '#3b82f6';
      if (food.type === 'SHRINK') color = '#a855f7';
      if (food.type === 'BONUS') color = '#f97316';

      ctx.fillStyle = color;
      ctx.shadowBlur = isTurbo ? 25 : 15;
      ctx.shadowColor = color;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // Draw Snake
    snake.forEach((segment, i) => {
      const isHead = i === 0;
      const x = segment.x * cellSize;
      const y = segment.y * cellSize;
      
      // Gradient effect along body
      const gradientFactor = i / snake.length;
      const bodyColor = isTurbo ? `hsl(${200 + gradientFactor * 60}, 100%, 50%)` : skin;
      const headColor = isTurbo ? '#3b82f6' : '#c026d3';

      ctx.fillStyle = isHead ? headColor : bodyColor;
      ctx.shadowBlur = isHead ? 20 : 8;
      ctx.shadowColor = isHead ? headColor : bodyColor;
      
      if (isHead) {
        ctx.beginPath();
        ctx.roundRect(x + 2, y + 2, cellSize - 4, cellSize - 4, 8);
        ctx.fill();
        
        ctx.fillStyle = 'white';
        ctx.shadowBlur = 0;
        const eyeSize = 3;
        const eyeOffset = 6;
        if (direction === 'UP' || direction === 'DOWN') {
           ctx.fillRect(x + eyeOffset, y + (direction === 'UP' ? eyeOffset : cellSize - 10), eyeSize, eyeSize);
           ctx.fillRect(x + cellSize - 10, y + (direction === 'UP' ? eyeOffset : cellSize - 10), eyeSize, eyeSize);
        } else {
           ctx.fillRect(x + (direction === 'LEFT' ? eyeOffset : cellSize - 10), y + eyeOffset, eyeSize, eyeSize);
           ctx.fillRect(x + (direction === 'LEFT' ? eyeOffset : cellSize - 10), y + cellSize - 10, eyeSize, eyeSize);
        }
      } else {
        const padding = 3 + (i / snake.length) * 3;
        ctx.beginPath();
        ctx.roundRect(x + padding, y + padding, cellSize - padding * 2, cellSize - padding * 2, 5);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    });

    gameLoopRef.current = requestAnimationFrame((t) => draw(ctx, t));
  }, [gameState, moveSnake, food, snake, direction, score, isTurbo]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    
    // Scale for high DPI
    const dpr = window.devicePixelRatio || 1;
    const size = Math.min(window.innerWidth - 40, 500);
    ctx.canvas.width = size * dpr;
    ctx.canvas.height = size * dpr;
    ctx.canvas.style.width = `${size}px`;
    ctx.canvas.style.height = `${size}px`;
    ctx.scale(dpr, dpr);

    gameLoopRef.current = requestAnimationFrame((t) => draw(ctx, t));
    return () => {
      if (gameLoopRef.current) cancelAnimationFrame(gameLoopRef.current);
    };
  }, [draw]);

  return (
    <div id="game-container" className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-4 font-sans overflow-hidden">
      {/* Background Glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden opacity-30">
        <div className="absolute top-1/4 -left-20 w-80 h-80 bg-fuchsia-600 rounded-full blur-[120px]" />
        <div className="absolute bottom-1/4 -right-20 w-80 h-80 bg-teal-500 rounded-full blur-[120px]" />
      </div>

      {/* Header / Scoreboard */}
      <div className="relative z-10 w-full max-w-[500px] flex justify-between items-center mb-6 px-4">
        <div className="flex flex-col">
          <span className="text-[10px] uppercase tracking-widest text-teal-400 font-bold mb-1 flex items-center gap-1">
             <Trophy size={10} /> Best
          </span>
          <span className="text-2xl font-mono leading-none tracking-tighter">{highScore.toString().padStart(4, '0')}</span>
        </div>
        
        <div className="text-center">
            <h1 className="text-xl font-bold tracking-tight text-white mb-2 italic">NEON·SNAKE</h1>
            <div className="flex gap-4 justify-center">
                <div className="text-center">
                    <span className="block text-[8px] uppercase tracking-widest text-slate-500">Level</span>
                    <span className="text-sm font-mono">{Math.floor(score / 50) + 1}</span>
                </div>
                <div className="text-center">
                    <span className="block text-[8px] uppercase tracking-widest text-slate-500">Speed</span>
                    <span className="text-sm font-mono">{Math.floor(score / 10) + 1}x</span>
                </div>
            </div>
        </div>

        <div className="flex flex-col items-end">
          <span className="text-[10px] uppercase tracking-widest text-fuchsia-400 font-bold mb-1 flex items-center gap-1">
            <Target size={10} /> Score
          </span>
          <span className="text-2xl font-mono leading-none tracking-tighter text-fuchsia-400">{score.toString().padStart(4, '0')}</span>
        </div>
      </div>

      {/* Main Game Area */}
      <div className="relative group">
        {/* Border Glow */}
        <div className="absolute -inset-1 bg-gradient-to-r from-fuchsia-600 to-teal-500 rounded-lg blur opacity-25 group-hover:opacity-40 transition duration-1000" />
        
        <canvas 
          ref={canvasRef} 
          className="relative bg-slate-900 rounded-lg shadow-2xl border border-slate-800"
        />

        {/* Overlays */}
        <AnimatePresence>
          {gameState === 'START' && (
            <motion.div 
              initial={{ opacity: 0 }} 
              animate={{ opacity: 1 }} 
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/80 rounded-lg backdrop-blur-sm"
            >
              <div className="p-8 text-center bg-slate-900 border border-slate-700/50 rounded-2xl shadow-2xl">
                <div className="mb-6 relative inline-block">
                    <Gamepad2 size={64} className="text-teal-400 mb-4 mx-auto" />
                    <motion.div 
                        animate={{ scale: [1, 1.2, 1], opacity: [0.3, 0.6, 0.3] }}
                        transition={{ repeat: Infinity, duration: 2 }}
                        className="absolute inset-0 bg-teal-500 blur-2xl -z-10"
                    />
                </div>
                <h2 className="text-3xl font-black mb-2 tracking-tighter">CYBER ARCADE</h2>
                <p className="text-slate-400 text-sm mb-6 max-w-[200px] mx-auto leading-relaxed">Collect energy cores, avoid the feedback loop.</p>
                
                {/* Skin Selector */}
                <div className="flex justify-center gap-2 mb-8">
                    {skins.map(s => (
                        <button 
                            key={s.name}
                            onClick={() => setSkin(s.color)}
                            className={`w-6 h-6 rounded-full border-2 transition-transform hover:scale-125 ${skin === s.color ? 'border-white scale-110 shadow-[0_0_10px_rgba(255,255,255,0.5)]' : 'border-transparent'}`}
                            style={{ backgroundColor: s.color }}
                            title={s.name}
                        />
                    ))}
                </div>

                <button 
                  onClick={startGame}
                  className="w-full bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold py-4 rounded-xl flex items-center justify-center gap-2 transition-all transform hover:scale-105 active:scale-95 shadow-[0_0_20px_rgba(45,212,191,0.4)]"
                >
                  <Play size={20} fill="currentColor" /> INITIALIZE
                </button>
              </div>
            </motion.div>
          )}

          {gameState === 'GAMEOVER' && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }} 
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/90 rounded-lg backdrop-blur-md"
            >
              <div className="text-center p-8">
                <span className="text-[10px] uppercase tracking-[0.3em] text-red-500 font-bold mb-4 block">System Failure</span>
                <h2 className="text-5xl font-black mb-2 text-transparent bg-clip-text bg-gradient-to-b from-white to-slate-400 italic">CRASHED</h2>
                <p className="text-slate-400 mb-8 border-y border-slate-800 py-4 font-mono">
                    <span className="block text-xs mb-1">FINAL TRANSMISSION</span>
                    <span className="text-2xl text-fuchsia-400">{score.toString().padStart(4, '0')}</span>
                </p>
                <button 
                  onClick={startGame}
                  className="w-full bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold py-4 rounded-xl flex items-center justify-center gap-2 transition-all transform hover:scale-105"
                >
                  <RotateCcw size={20} /> REBOOT
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Controls & Tools */}
      <div className="mt-8 w-full max-w-[500px] flex justify-between items-end px-4">
        {/* Mobile D-Pad (Visible on all, functional on touch) */}
        <div className="grid grid-cols-3 gap-2 md:opacity-50">
            <div />
            <button 
                className="w-12 h-12 bg-slate-800/50 rounded-xl flex items-center justify-center active:bg-teal-500 group"
                onPointerDown={() => direction !== 'DOWN' && setNextDirection('UP')}
            >
                <ChevronUp className="group-active:text-slate-950 transition-colors" />
            </button>
            <div />
            <button 
                className="w-12 h-12 bg-slate-800/50 rounded-xl flex items-center justify-center active:bg-teal-500 group"
                onPointerDown={() => direction !== 'RIGHT' && setNextDirection('LEFT')}
            >
                <ChevronLeft className="group-active:text-slate-950 transition-colors" />
            </button>
            <button 
                className="w-12 h-12 bg-slate-800/50 rounded-xl flex items-center justify-center active:bg-teal-500 group"
                onPointerDown={() => direction !== 'UP' && setNextDirection('DOWN')}
            >
                <ChevronDown className="group-active:text-slate-950 transition-colors" />
            </button>
            <button 
                className="w-12 h-12 bg-slate-800/50 rounded-xl flex items-center justify-center active:bg-teal-500 group"
                onPointerDown={() => direction !== 'LEFT' && setNextDirection('RIGHT')}
            >
                <ChevronRight className="group-active:text-slate-950 transition-colors" />
            </button>
        </div>

        <div className="flex flex-col gap-3 items-end">
            <button 
              onClick={() => {
                const newVal = !isMuted;
                setIsMuted(newVal);
                sounds.toggle(!newVal);
              }}
              className="p-3 bg-slate-800/50 rounded-full hover:bg-slate-700 transition-colors border border-slate-700/50"
            >
              {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
            </button>
            
            <div className="bg-slate-900 border border-slate-800 p-3 rounded-xl flex gap-3 text-xs uppercase tracking-widest text-slate-500">
                <div className="flex items-center gap-1"><Zap size={14} className="text-blue-500" /> Speed</div>
                <div className="flex items-center gap-1"><Star size={14} className="text-orange-500" /> Bonus</div>
            </div>
        </div>
      </div>

      {/* Footer Meta */}
      <div className="mt-8 text-[10px] text-slate-600 uppercase tracking-[0.2em] font-mono">
        v1.0.4 // protocol: neon-snake // hardware: neural-link
      </div>
    </div>
  );
}
