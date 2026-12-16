import { BookOpen, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { soundEngine, type AudioSettings } from './audio/soundEngine.ts';
import { runAllBotWorkshops } from './bots/botAI.ts';
import { AutopsyView } from './components/AutopsyView.tsx';
import { BattleView } from './components/BattleView.tsx';
import { MatchSetupView } from './components/MatchSetupView.tsx';
import { SandboxView } from './components/SandboxView.tsx';
import { UnitCodexModal } from './components/UnitCodexModal.tsx';
import { WorkshopView } from './components/WorkshopView.tsx';
import {
  advanceToNextWorkshop,
  createMatch,
  resolveRoundComplete,
} from './sim/match.ts';
import type { MatchState, RoundAutopsy, SimSnapshot } from './sim/types.ts';
import {
  buildMatchConfigFromSetup,
  createDefaultSoloSetup,
  type SoloSetupFormState,
} from './ui/matchSetup.ts';

type WorkspaceMode = 'SOLO_MATCH' | 'SANDBOX';

export default function App() {
  const [mode, setMode] = useState<WorkspaceMode>('SOLO_MATCH');
  const [setupForm, setSetupForm] = useState<SoloSetupFormState>(() => createDefaultSoloSetup());
  const [match, setMatch] = useState<MatchState | null>(null);
  const [lastBattleSnapshot, setLastBattleSnapshot] = useState<SimSnapshot | null>(null);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => soundEngine.getSettings());
  const [codexOpen, setCodexOpen] = useState<boolean>(false);

  useEffect(() => {
    return soundEngine.subscribe(setAudioSettings);
  }, []);

  const humanId = match?.participants[0]?.id ?? 'player-1';

  const handleStartSoloMatch = () => {
    soundEngine.playUpgrade();
    const config = buildMatchConfigFromSetup(setupForm);
    let started = createMatch(config);
    if (started.spectateAllBots) {
      started = runAllBotWorkshops(started);
      started = { ...started, phase: 'BATTLE' };
    }
    setLastBattleSnapshot(null);
    setMatch(started);
    setMode('SOLO_MATCH');
  };

  const handleLaunchBattle = () => {
    if (!match) return;
    soundEngine.playSpend();
    soundEngine.resetBattleDiff();
    const afterBots = runAllBotWorkshops(match);
    setMatch({ ...afterBots, phase: 'BATTLE' });
  };

  const handleBattleComplete = (autopsy: RoundAutopsy, finalSnap: SimSnapshot) => {
    if (!match) return;
    const won = autopsy.winnerWarbandId === humanId;
    soundEngine.playRoundEnd(won);
    setLastBattleSnapshot(finalSnap);
    const resolved = resolveRoundComplete(match, autopsy);
    setMatch(resolved);
  };

  const handleContinueNextRound = () => {
    if (!match) return;
    soundEngine.playSpend();
    let next = advanceToNextWorkshop(match);
    if (next.spectateAllBots && next.phase === 'WORKSHOP') {
      next = runAllBotWorkshops(next);
      next = { ...next, phase: 'BATTLE' };
    }
    setMatch(next);
  };

  const handleReturnToSetup = () => {
    soundEngine.playHover();
    setMatch(null);
    setLastBattleSnapshot(null);
    setMode('SOLO_MATCH');
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0B0E14] text-[#e6edf5]">
      {/* Slim Full-Viewport Top Navigation & Persistent Audio Control Bar */}
      <header className="h-12 shrink-0 flex items-center justify-between gap-6 px-5 border-b border-white/10 bg-[#0d111a]/95 z-30">
        <button
          type="button"
          onClick={handleReturnToSetup}
          className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer hover:text-amber-300 transition-colors"
        >
          Warband Arena
        </button>

        <nav className="flex items-center gap-6 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode('SOLO_MATCH')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 ${
              mode === 'SOLO_MATCH'
                ? 'text-white border-b-2 border-amber-400'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Solo Match
          </button>
          <button
            type="button"
            onClick={() => setMode('SANDBOX')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 ${
              mode === 'SANDBOX'
                ? 'text-white border-b-2 border-amber-400'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Sandbox
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playHover();
              setCodexOpen(true);
            }}
            className="inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 text-slate-400 hover:text-amber-300"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Units
          </button>
        </nav>

        {/* Right Zone: Persistent Audio Mute + Volume Slider + Match Action */}
        <div className="flex items-center gap-4 shrink-0">
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#131822] border border-white/10">
            <button
              type="button"
              onClick={() => soundEngine.toggleMute()}
              title={audioSettings.muted ? 'Unmute Audio' : 'Mute Audio'}
              className="text-slate-300 hover:text-amber-300 transition-colors cursor-pointer"
            >
              {audioSettings.muted || audioSettings.volume === 0 ? (
                <VolumeX className="w-4 h-4 text-slate-500" />
              ) : (
                <Volume2 className="w-4 h-4 text-amber-400" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audioSettings.muted ? 0 : audioSettings.volume}
              aria-label="Audio Volume"
              onChange={(e) => soundEngine.setVolume(Number.parseFloat(e.target.value))}
              className="audio-slider w-16 sm:w-20"
            />
          </div>

          {mode === 'SOLO_MATCH' && match ? (
            <button
              type="button"
              onClick={handleReturnToSetup}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/10 bg-[#131822] text-slate-200 hover:bg-[#1c2333] transition-colors whitespace-nowrap cursor-pointer"
            >
              Exit Match
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartSoloMatch}
              className="cta-essence px-3.5 py-1.5 text-xs font-bold rounded-lg whitespace-nowrap cursor-pointer"
            >
              Enter Arena
            </button>
          )}
        </div>
      </header>

      {/* Main Full-Viewport Stage (Zero Outer Scrollbars) */}
      <main className="flex-1 min-h-0 relative overflow-hidden flex flex-col">
        {mode === 'SANDBOX' ? (
          <SandboxView />
        ) : !match ? (
          <MatchSetupView
            form={setupForm}
            onChange={setSetupForm}
            onStartMatch={handleStartSoloMatch}
          />
        ) : match.phase === 'WORKSHOP' ? (
          <WorkshopView
            match={match}
            humanId={humanId}
            onUpdateMatch={setMatch}
            onLaunchBattle={handleLaunchBattle}
          />
        ) : match.phase === 'BATTLE' ? (
          <BattleView
            key={`battle-r${match.round}-${match.matchSeed}`}
            match={match}
            onBattleComplete={handleBattleComplete}
          />
        ) : (
          <AutopsyView
            match={match}
            humanId={humanId}
            backdropSnapshot={lastBattleSnapshot}
            onContinueNextRound={handleContinueNextRound}
            onPlayAgain={handleReturnToSetup}
          />
        )}
      </main>

      {codexOpen && (
        <UnitCodexModal
          initialFaction={match?.participants[0]?.faction ?? setupForm.playerFaction}
          onClose={() => setCodexOpen(false)}
        />
      )}
    </div>
  );
}
