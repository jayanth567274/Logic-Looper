import React, { useState, useEffect, useMemo, useCallback } from "react";
import { createRoot } from "react-dom/client";
import { GoogleGenAI } from "@google/genai";
import { 
  Brain, 
  RefreshCw, 
  Trophy, 
  HelpCircle, 
  Calendar, 
  CheckCircle2, 
  XCircle,
  Lightbulb,
  Loader2,
  Sparkles
} from "lucide-react";

// --- Game Logic & Utilities ---

// Seeded Random Number Generator (Mulberry32)
// This ensures the puzzle is the same for everyone on the same day.
function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Generate a seed from the date string YYYY-MM-DD
function getDailySeed() {
  const now = new Date();
  const dateString = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  // Simple hash of the date string to get an integer seed
  let hash = 0;
  for (let i = 0; i < dateString.length; i++) {
    const char = dateString.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return { seed: Math.abs(hash), dateString };
}

const GRID_SIZE = 5;

type PuzzleState = {
  grid: number[][];
  rowTargets: number[];
  colTargets: number[];
  solution: boolean[][];
};

function generatePuzzle(seed: number): PuzzleState {
  const random = mulberry32(seed);
  
  // 1. Generate random grid
  const grid: number[][] = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    const row: number[] = [];
    for (let c = 0; c < GRID_SIZE; c++) {
      // Numbers 1-9
      row.push(Math.floor(random() * 9) + 1);
    }
    grid.push(row);
  }

  // 2. Create a solution mask (decide which cells are 'active')
  const solution: boolean[][] = [];
  const rowTargets = new Array(GRID_SIZE).fill(0);
  const colTargets = new Array(GRID_SIZE).fill(0);

  for (let r = 0; r < GRID_SIZE; r++) {
    const solRow: boolean[] = [];
    for (let c = 0; c < GRID_SIZE; c++) {
      // ~60% chance a cell is part of the solution
      const isActive = random() > 0.4;
      solRow.push(isActive);
      
      if (isActive) {
        rowTargets[r] += grid[r][c];
        colTargets[c] += grid[r][c];
      }
    }
    solution.push(solRow);
  }

  // Ensure no row/col is empty (trivial case)
  // If a target is 0, we just force one cell on. 
  // (In a production app we might regenerate, but this is a quick fix for stability)
  for(let i=0; i<GRID_SIZE; i++) {
    if (rowTargets[i] === 0) {
      solution[i][0] = true;
      rowTargets[i] += grid[i][0];
      colTargets[0] += grid[i][0];
    }
    if (colTargets[i] === 0) {
      solution[0][i] = true;
      rowTargets[0] += grid[0][i];
      colTargets[i] += grid[0][i];
    }
  }

  return { grid, rowTargets, colTargets, solution };
}

// --- Components ---

function App() {
  const [gameState, setGameState] = useState<{
    puzzle: PuzzleState | null;
    selected: boolean[][];
    isWon: boolean;
    dateString: string;
  }>({ puzzle: null, selected: [], isWon: false, dateString: "" });

  const [streak, setStreak] = useState(0);
  const [showWinModal, setShowWinModal] = useState(false);
  const [aiHint, setAiHint] = useState<string | null>(null);
  const [isAiThinking, setIsAiThinking] = useState(false);

  // Initialize Game
  useEffect(() => {
    const { seed, dateString } = getDailySeed();
    const puzzle = generatePuzzle(seed);
    
    // Check localStorage for saved state
    const savedState = localStorage.getItem(`logic-looper-${dateString}`);
    const savedStreak = parseInt(localStorage.getItem('logic-looper-streak') || '0');
    
    setStreak(savedStreak);

    if (savedState) {
      const parsed = JSON.parse(savedState);
      setGameState({
        puzzle,
        selected: parsed.selected,
        isWon: parsed.isWon,
        dateString
      });
      if (parsed.isWon) setShowWinModal(true);
    } else {
      // Start fresh - all cells selected by default makes it a subtraction game (easier mental model)
      // Or all deselected? 
      // Let's go with All Selected. It's often easier to subtract to reach a target.
      const initialSelected = Array(GRID_SIZE).fill(null).map(() => Array(GRID_SIZE).fill(true));
      setGameState({
        puzzle,
        selected: initialSelected,
        isWon: false,
        dateString
      });
    }
  }, []);

  // Save State on Change
  useEffect(() => {
    if (!gameState.puzzle) return;
    localStorage.setItem(`logic-looper-${gameState.dateString}`, JSON.stringify({
      selected: gameState.selected,
      isWon: gameState.isWon
    }));
  }, [gameState]);

  // Handle Cell Click
  const toggleCell = (r: number, c: number) => {
    if (gameState.isWon) return;

    const newSelected = gameState.selected.map(row => [...row]);
    newSelected[r][c] = !newSelected[r][c];

    // Check Win Condition
    let won = true;
    const currentRows = new Array(GRID_SIZE).fill(0);
    const currentCols = new Array(GRID_SIZE).fill(0);

    for (let i = 0; i < GRID_SIZE; i++) {
      for (let j = 0; j < GRID_SIZE; j++) {
        if (newSelected[i][j]) {
          currentRows[i] += gameState.puzzle!.grid[i][j];
          currentCols[j] += gameState.puzzle!.grid[i][j];
        }
      }
    }

    // Verify against targets
    for (let i = 0; i < GRID_SIZE; i++) {
      if (currentRows[i] !== gameState.puzzle!.rowTargets[i]) won = false;
      if (currentCols[i] !== gameState.puzzle!.colTargets[i]) won = false;
    }

    if (won && !gameState.isWon) {
      // Update Streak
      const lastWinDate = localStorage.getItem('logic-looper-last-win');
      if (lastWinDate !== gameState.dateString) {
        // Simple streak logic: if last win was yesterday, increment. Else, if today, same. Else reset.
        // For MVP simplicity, we just increment if it's a new day win.
        const newStreak = streak + 1;
        setStreak(newStreak);
        localStorage.setItem('logic-looper-streak', newStreak.toString());
        localStorage.setItem('logic-looper-last-win', gameState.dateString);
      }
      setShowWinModal(true);
    }

    setGameState(prev => ({ ...prev, selected: newSelected, isWon: won }));
    setAiHint(null); // Clear hint on move
  };

  const getAIHint = async () => {
    if (!gameState.puzzle || isAiThinking) return;
    setIsAiThinking(true);
    setAiHint(null);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      // Calculate current sums for context
      const currentRows = new Array(GRID_SIZE).fill(0);
      const currentCols = new Array(GRID_SIZE).fill(0);
      for (let i = 0; i < GRID_SIZE; i++) {
        for (let j = 0; j < GRID_SIZE; j++) {
          if (gameState.selected[i][j]) {
            currentRows[i] += gameState.puzzle.grid[i][j];
            currentCols[j] += gameState.puzzle.grid[i][j];
          }
        }
      }

      // Construct prompt
      const prompt = `
        I am playing a logic puzzle called "Sum Grid". 
        I have a 5x5 grid of numbers. I can toggle numbers ON or OFF.
        Goal: The sum of ON numbers in each row must match the Row Target. Same for columns.
        
        Grid Numbers: ${JSON.stringify(gameState.puzzle.grid)}
        Target Row Sums: ${JSON.stringify(gameState.puzzle.rowTargets)}
        Target Col Sums: ${JSON.stringify(gameState.puzzle.colTargets)}
        
        Current ON/OFF State (1=ON, 0=OFF): 
        ${JSON.stringify(gameState.selected.map(r => r.map(c => c ? 1 : 0)))}
        
        Current Row Sums: ${JSON.stringify(currentRows)}
        Current Col Sums: ${JSON.stringify(currentCols)}

        Task: Analyze the discrepancies between Current Sums and Target Sums.
        Find ONE specific number that should be toggled (either turned ON or OFF) to make progress.
        Do not just give me the answer. Give me a logical deduction hint, like "Row 3 is currently 25 but needs to be 15. Look for a number to deselect." or "Column 2 is under the target. You might need to add a small number back."
        Keep the hint short, encouraging, and under 30 words.
      `;

      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: prompt,
      });

      setAiHint(response.text);
    } catch (error) {
      console.error(error);
      setAiHint("My neural circuits are currently overloaded. Try using your own logic for a moment!");
    } finally {
      setIsAiThinking(false);
    }
  };

  if (!gameState.puzzle) return <div className="min-h-screen bg-slate-900 flex items-center justify-center text-cyan-400"><Loader2 className="animate-spin h-8 w-8"/></div>;

  // Render Helpers
  const renderCell = (r: number, c: number) => {
    const val = gameState.puzzle!.grid[r][c];
    const isSelected = gameState.selected[r][c];
    const isWon = gameState.isWon;

    return (
      <button
        key={`${r}-${c}`}
        onClick={() => toggleCell(r, c)}
        disabled={isWon}
        className={`
          w-10 h-10 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-lg sm:text-xl font-bold mono cell-transition select-none
          ${isSelected 
            ? 'bg-cyan-600 text-white shadow-[0_0_15px_rgba(8,145,178,0.5)] transform scale-100 hover:scale-105' 
            : 'bg-slate-800 text-slate-500 transform scale-90 hover:bg-slate-700'}
          ${isWon && isSelected ? 'bg-green-500 shadow-[0_0_15px_rgba(34,197,94,0.6)]' : ''}
        `}
      >
        {val}
      </button>
    );
  };

  // Calculate dynamic sums for UI feedback
  const getCurrentSums = () => {
    const rSums = new Array(GRID_SIZE).fill(0);
    const cSums = new Array(GRID_SIZE).fill(0);
    gameState.puzzle!.grid.forEach((row, r) => {
      row.forEach((val, c) => {
        if (gameState.selected[r][c]) {
          rSums[r] += val;
          cSums[c] += val;
        }
      });
    });
    return { rSums, cSums };
  };

  const { rSums, cSums } = getCurrentSums();

  const getIndicatorColor = (current: number, target: number) => {
    if (current === target) return "text-green-400 bg-green-900/20 border-green-500/50";
    if (current > target) return "text-red-400 bg-red-900/20 border-red-500/50";
    return "text-yellow-100 bg-slate-800 border-slate-700"; // Under
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center py-6 px-4">
      {/* Header */}
      <header className="w-full max-w-lg flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-cyan-400 to-purple-500 tracking-tight flex items-center gap-2">
            <Brain className="text-cyan-400" size={24} />
            LOGIC LOOPER
          </h1>
          <div className="flex items-center gap-2 text-xs text-slate-400 mt-1 mono">
            <Calendar size={12} />
            <span>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex flex-col items-end">
            <span className="text-xs text-slate-500 uppercase font-bold tracking-wider">Streak</span>
            <div className="flex items-center gap-1 text-yellow-400 font-bold font-mono">
              <Trophy size={16} />
              {streak}
            </div>
          </div>
        </div>
      </header>

      {/* Game Area */}
      <main className="w-full max-w-lg flex flex-col items-center">
        
        {/* Top Instructions / Status */}
        <div className="w-full flex justify-between items-center mb-6 px-2">
          <div className="text-sm text-slate-400">
            Make rows & cols match targets.
          </div>
          <div className="flex gap-2">
            <button 
              onClick={getAIHint}
              disabled={gameState.isWon || isAiThinking}
              className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-purple-900/30 text-purple-300 border border-purple-500/30 hover:bg-purple-900/50 transition-colors text-xs font-semibold disabled:opacity-50"
            >
              {isAiThinking ? <Loader2 className="animate-spin" size={14} /> : <Sparkles size={14} />}
              AI HINT
            </button>
          </div>
        </div>

        {/* Hint Display */}
        {aiHint && (
          <div className="w-full mb-6 p-4 bg-purple-950/40 border border-purple-500/30 rounded-xl flex items-start gap-3 animate-in fade-in slide-in-from-top-2">
            <Lightbulb className="text-yellow-400 shrink-0 mt-0.5" size={18} />
            <p className="text-sm text-purple-100 leading-relaxed">{aiHint}</p>
          </div>
        )}

        {/* The Grid Container */}
        <div className="relative p-4 bg-slate-900 rounded-2xl shadow-2xl border border-slate-800">
          
          <div className="grid grid-cols-[auto_1fr] gap-4">
            
            {/* Top Left Corner (Empty) */}
            <div className="w-8 h-8 sm:w-10 sm:h-10"></div>

            {/* Column Targets (Top Row) */}
            <div className="grid grid-cols-5 gap-2 sm:gap-3 mb-2">
              {gameState.puzzle.colTargets.map((target, i) => (
                <div 
                  key={`col-target-${i}`} 
                  className={`flex flex-col items-center justify-center w-10 h-10 sm:w-14 sm:h-14 rounded-lg border ${getIndicatorColor(cSums[i], target)} transition-colors duration-300`}
                >
                  <span className="text-xs sm:text-xs text-slate-400 mb-0.5 opacity-70">COL</span>
                  <span className="font-mono font-bold text-sm sm:text-lg">{target}</span>
                </div>
              ))}
            </div>

            {/* Row Targets (Left Column) */}
            <div className="flex flex-col gap-2 sm:gap-3 mr-2">
              {gameState.puzzle.rowTargets.map((target, i) => (
                <div 
                  key={`row-target-${i}`} 
                  className={`flex flex-col items-center justify-center w-8 h-10 sm:w-10 sm:h-14 rounded-lg border ${getIndicatorColor(rSums[i], target)} transition-colors duration-300`}
                >
                  <span className="text-[10px] sm:text-xs text-slate-400 mb-0.5 opacity-70">ROW</span>
                  <span className="font-mono font-bold text-sm sm:text-lg">{target}</span>
                </div>
              ))}
            </div>

            {/* Main Grid Buttons */}
            <div className="grid grid-cols-5 gap-2 sm:gap-3">
              {gameState.puzzle.grid.map((row, r) => 
                row.map((_, c) => renderCell(r, c))
              )}
            </div>

          </div>
        </div>

      </main>

      {/* Win Modal */}
      {showWinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-slate-900 border border-cyan-500/30 w-full max-w-sm rounded-2xl p-6 shadow-[0_0_50px_rgba(8,145,178,0.3)] transform animate-in zoom-in-95">
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 bg-gradient-to-tr from-cyan-500 to-purple-600 rounded-full flex items-center justify-center mb-4 shadow-lg">
                <CheckCircle2 className="text-white w-8 h-8" />
              </div>
              <h2 className="text-2xl font-bold text-white mb-2">Puzzle Solved!</h2>
              <p className="text-slate-400 mb-6">
                Excellent logic! You've maintained your streak and exercised your brain today.
              </p>
              
              <div className="bg-slate-800/50 rounded-xl p-4 w-full mb-6 grid grid-cols-2 gap-4">
                <div className="flex flex-col items-center">
                  <span className="text-slate-500 text-xs uppercase font-bold">Streak</span>
                  <span className="text-2xl font-mono text-yellow-400">{streak}</span>
                </div>
                <div className="flex flex-col items-center">
                  <span className="text-slate-500 text-xs uppercase font-bold">Puzzle</span>
                  <span className="text-2xl font-mono text-cyan-400">#{(gameState.dateString.split('-')[2])}</span>
                </div>
              </div>

              <button 
                onClick={() => setShowWinModal(false)}
                className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold transition-all"
              >
                See Board
              </button>
              <p className="mt-4 text-xs text-slate-600">
                New puzzle available tomorrow
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="mt-auto pt-10 text-slate-600 text-xs text-center">
        <p>Logic Looper &copy; 2025</p>
      </footer>
    </div>
  );
}

const root = createRoot(document.getElementById("root")!);
root.render(<App />);
