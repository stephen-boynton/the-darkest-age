<script lang="ts">
	import { onMount } from 'svelte';
	import { blankCard, canonicalCardToDraft, draftToCanonicalCard, validateDraft, type CardDraft } from './lib/card-draft';
	import type { CanonicalCard } from './lib/canonical-card';
	import { slugify } from './lib/slug';
	import { cardThumbUrl } from './lib/art';
	import { emptyDeckDraft, deckDraftToDefinition, deckDefinitionToDraft, canonicalDeckToDefinition, validateDeckDraft, type DeckDraft } from './lib/deck-draft';
	import DeckBuilder from './lib/components/DeckBuilder.svelte';
	import ErrorBanner from './lib/components/ErrorBanner.svelte';
	import { diffLines } from './lib/diff';
	import type { ArtTuple } from './lib/api';
	import { EditorSession } from './lib/editor-session.svelte';
	import type { CanonicalClassEntry, CanonicalDeckEntry, ClassDefinition, DeckDefinition, FieldError } from './lib/types';
	import { emptyClassDraft, classDraftToDefinition, classDefinitionToDraft, canonicalClassToDefinition, validateClassDraft, type ClassDraft } from './lib/class-draft';
	import ClassForm from './lib/components/ClassForm.svelte';
	import ClassPreview from './lib/components/ClassPreview.svelte';
	import CardForm from './lib/components/CardForm.svelte';
	import CardPreview from './lib/components/CardPreview.svelte';
	import SettingsForm from './lib/components/SettingsForm.svelte';
	import BalanceLab from './lib/components/BalanceLab.svelte';
	import { DEFAULT_SETTINGS, type Settings } from '../../content/settings';
	import { draftToSettings, settingsToDraft, validateSettingsDraft, type SettingsDraft } from './lib/settings-draft';

	let cardFile = $state<{ cards: CanonicalCard[]; hash: string }>({ cards: [], hash: '' });
	// Canonical deck catalog: { deckId: { name, description, cards } } plus the file content hash.
	let decks = $state<{ decks: Record<string, CanonicalDeckEntry>; hash: string }>({ decks: {}, hash: '' });
	// Canonical class catalog: { classId: { name, description, classType, … } } plus the file content hash.
	let classes = $state<{ classes: Record<string, CanonicalClassEntry>; hash: string }>({ classes: {}, hash: '' });
	// Canonical settings: the player-experience tunables plus the file content hash.
	let settingsFile = $state<{ settings: Settings; hash: string }>({ settings: DEFAULT_SETTINGS, hash: '' });
	let settingsActive = $state(false);
	let balanceActive = $state(false);
	let settingsDraft = $state<SettingsDraft>(settingsToDraft(DEFAULT_SETTINGS));
	let settingsStatus = $state('');
	const settingsErrors = $derived(validateSettingsDraft(settingsDraft));
	const settingsDirty = $derived(JSON.stringify(settingsDraft) !== JSON.stringify(settingsToDraft(settingsFile.settings)));
	let families: ArtTuple[] = $state([]);
	let portraits: string[] = $state([]);

	const firstFamily = $derived(families.length > 0 ? families[0].family : '');

	const cardSession = new EditorSession<CardDraft, CanonicalCard>({
		endpoint: '/api/save-card',
		conflictPrompt: () => 'cards.json was modified externally. Overwrite anyway?',
		saveBody: (doc, hash): unknown => ({ card: doc, mode: cardSession.isNew ? 'create' : 'upsert', _hash: hash }),
		blank: () => blankCard(firstFamily),
		toDoc: (draft) => draftToCanonicalCard(draft).card,
		fromDoc: canonicalCardToDraft,
		validate: validateDraft,
	});

	const deckSession = new EditorSession<DeckDraft, DeckDefinition>({
		endpoint: '/api/save-deck',
		conflictPrompt: (doc) => `decks.json was modified externally (deck "${doc.id}"). Overwrite anyway?`,
		saveBody: (doc, hash): unknown => ({ deck: doc, mode: deckSession.isNew ? 'create' : 'upsert', _hash: hash }),
		blank: () => emptyDeckDraft(),
		toDoc: deckDraftToDefinition,
		fromDoc: deckDefinitionToDraft,
		// Names must stay unique across decks, as the content catalog requires.
		validate: (draft: DeckDraft): FieldError[] => validateDeckDraft(draft, Object.entries(decks.decks).filter(([id]) => id !== deckSession.originalId).map(([, deck]) => deck.name)),
	});

	const classSession = new EditorSession<ClassDraft, ClassDefinition>({
		endpoint: '/api/save-class',
		conflictPrompt: (doc) => `classes.json was modified externally (class "${doc.id}"). Overwrite anyway?`,
		saveBody: (doc, hash): unknown => ({ class: doc, mode: classSession.isNew ? 'create' : 'upsert', _hash: hash }),
		blank: () => emptyClassDraft(),
		toDoc: classDraftToDefinition,
		fromDoc: classDefinitionToDraft,
		// Names must stay unique across classes, and the default deck must exist, as the content catalog requires.
		validate: (draft: ClassDraft): FieldError[] => validateClassDraft(draft, {
			otherNames: Object.entries(classes.classes).filter(([id]) => id !== classSession.originalId).map(([, klass]) => klass.name),
			deckIds: Object.keys(decks.decks),
		}),
	});
	const classOptions = $derived(Object.entries(classes.classes).map(([id, klass]) => ({ id, name: klass.name, defaultDeck: klass.defaultDeck })));
	const deckOptions = $derived(Object.entries(decks.decks).map(([id, deck]) => ({ id, name: deck.name })));
	/** The classes using each deck as their default, by name: the deck delete guard, visible before a click. */
	const defaultFor = $derived(Object.values(classes.classes).reduce<Record<string, string[]>>((users, klass) => {
		(users[klass.defaultDeck] ??= []).push(klass.name);
		return users;
	}, {}));
	/** The home list's status line: the latest delete outcome or refusal. */
	let listStatus = $state('');

	let showDiff = $state(false);
	let deckBuilderVersion = $state(0); // bump to remount DeckBuilder with fresh state
	const diff = $derived(cardSession.dirty ? diffLines(cardSession.savedSnapshot === '' ? '' : JSON.stringify(JSON.parse(cardSession.savedSnapshot), null, '\t') + '\n', JSON.stringify(draftToCanonicalCard(cardSession.draft).card, null, '\t') + '\n') : []);

	onMount(async () => {
		await reload();
	});

	async function reload() {
		const [cardsRes, decksRes, classesRes, artRes, portraitsRes, settingsRes] = await Promise.all([
			fetch('/api/cards'),
			fetch('/api/decks'),
			fetch('/api/classes'),
			fetch('/api/art-families'),
			fetch('/api/portraits'),
			fetch('/api/settings'),
		]);
		if (cardsRes.ok) cardFile = await cardsRes.json();
		if (decksRes.ok) decks = await decksRes.json();
		if (classesRes.ok) classes = await classesRes.json();
		if (artRes.ok) families = await artRes.json();
		if (portraitsRes.ok) portraits = await portraitsRes.json();
		if (settingsRes.ok) {
			settingsFile = await settingsRes.json();
			// Never overwrite what the user is typing; an untouched draft follows the file.
			if (!settingsDirty) settingsDraft = settingsToDraft(settingsFile.settings);
		}
	}

	function openSettings() {
		cardSession.active = false; deckSession.active = false; classSession.active = false; balanceActive = false;
		settingsDraft = settingsToDraft(settingsFile.settings);
		settingsStatus = '';
		settingsActive = true;
	}

	function openBalance() {
		if (settingsActive && settingsDirty && !confirm('Discard unsaved settings changes?')) return;
		cardSession.active = false; deckSession.active = false; classSession.active = false; settingsActive = false;
		balanceActive = true;
	}

	function closeSettings() {
		if (settingsDirty && !confirm('Discard unsaved settings changes?')) return;
		settingsActive = false;
	}

	async function saveSettingsDoc(): Promise<boolean> {
		settingsStatus = '';
		if (settingsErrors.length > 0) {
			settingsStatus = 'Fix validation errors before saving.';
			return false;
		}
		const res = await fetch('/api/save-settings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ settings: draftToSettings(settingsDraft), _hash: settingsFile.hash }),
		});
		const body = await res.json();
		if (body.status === 'conflict') {
			if (!confirm('settings.json was modified externally. Overwrite anyway?')) return false;
			settingsFile.hash = body.actualHash;
			return saveSettingsDoc();
		}
		if (!res.ok || body.status !== 'saved') {
			settingsStatus = `Save failed: ${body.error ?? res.statusText}`;
			return false;
		}
		settingsFile = { settings: JSON.parse(JSON.stringify(draftToSettings(settingsDraft))), hash: body.hash };
		settingsStatus = 'Saved settings.json. Restart the game server and reload the client to apply.';
		return true;
	}

	function discard() {
		cardSession.discard();
	}

	async function save() {
		cardSession.status = '';
		if (cardSession.errors.length > 0) {
			cardSession.status = 'Fix validation errors before saving.';
			return;
		}
		const doc = draftToCanonicalCard(cardSession.draft).card;
		if (cardSession.isNew && cardFile.cards.some((c) => c.id === doc.id)) {
			cardSession.status = `A card with id "${doc.id}" already exists in cards.json. Use Save as new or edit it from the list.`;
			return;
		}
		const renamed = !cardSession.isNew && cardSession.originalId && doc.id !== cardSession.originalId;
		if (renamed && cardFile.cards.some((c) => c.id === doc.id)) {
			cardSession.status = `A card with id "${doc.id}" already exists in cards.json. Choose a different ID.`;
			return;
		}
		if (renamed) {
			if (!confirm(`Rename "${cardSession.originalId}" to "${doc.id}"? The old file will be removed.`)) return;
		}
		if (!(await cardSession.save(doc))) return;
		cardFile.hash = cardSession.originalHash ?? cardFile.hash;
		if (renamed) {
			const res = await fetch('/api/delete-card', { method: 'POST', body: JSON.stringify({ id: cardSession.originalId }) });
			if (res.ok) cardFile.hash = (await res.json()).hash ?? cardFile.hash;
		}
		cardSession.originalId = doc.id;
		cardSession.isNew = false;
		cardSession.status = `Saved ${doc.id} into cards.json`;
		await reload();
	}

	async function saveAsNew() {
		cardSession.status = '';
		if (cardSession.errors.length > 0) {
			cardSession.status = 'Fix validation errors before saving.';
			return;
		}
		const name = prompt('New card name:', cardSession.draft.name ? cardSession.draft.name + ' II' : '');
		if (!name) return;
		const doc = { ...draftToCanonicalCard(cardSession.draft).card, name, id: uniqueSlug(slugify(name)) };
		if (!(await cardSession.save(doc))) return;
		cardFile.hash = cardSession.originalHash ?? cardFile.hash;
		cardSession.originalId = doc.id;
		cardSession.draft = canonicalCardToDraft(doc);
		cardSession.isNew = false;
		cardSession.status = `Saved ${doc.id} into cards.json`;
		await reload();
	}

	function uniqueSlug(base: string): string {
		let id = base || 'card';
		let n = 2;
		const taken = new Set(cardFile.cards.map((c) => c.id));
		while (taken.has(id) && id !== cardSession.originalId) id = `${base}_${n++}`;
		return id;
	}

	function onKeyDown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key === 's') {
			event.preventDefault();
			if (settingsActive) void saveSettingsDoc();
			else if (classSession.active) void saveClassDoc();
			else if (deckSession.active) void saveDeckDoc();
			else if (cardSession.active) void save();
		}
	}

	async function deleteCard(canonical: CanonicalCard) {
		if (!confirm(`Delete '${canonical.name}'? This removes it from cards.json and cannot be undone.`)) return;
		const res = await fetch('/api/delete-card', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: canonical.id }),
		});
		const body = await res.json();
		if (res.ok && body.status === 'deleted') cardFile.hash = body.hash;
		else if (!res.ok && body.status !== 'missing') {
			listStatus = `Delete failed: ${body.error ?? res.statusText}`;
			return;
		}
		listStatus = `Deleted ${canonical.id} from cards.json`;
		await reload();
	}

	// ------------------------------------------------------------------
	// Deck builder flow
	// ------------------------------------------------------------------
	function updateDeckDraft(d: DeckDraft) {
		deckSession.draft = d;
	}

	async function deleteDeckEntry(deckId: string) {
		if (!confirm(`Delete deck '${deckId}'? This removes it from decks.json and cannot be undone.`)) return;
		const res = await fetch('/api/delete-deck', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: deckId }),
		});
		const body = await res.json();
		if (res.ok && body.status === 'deleted') decks.hash = body.hash;
		else if (!res.ok && body.status !== 'missing') {
			listStatus = `Delete failed: ${body.error ?? res.statusText}`;
			return;
		}
		listStatus = `Deleted deck "${deckId}" from decks.json`;
		await reload();
	}

	// ------------------------------------------------------------------
	// Class editor flow
	// ------------------------------------------------------------------
	async function deleteClassEntry(classId: string) {
		if (!confirm(`Delete class '${classId}'? This removes it from classes.json and cannot be undone.`)) return;
		const res = await fetch('/api/delete-class', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: classId }),
		});
		const body = await res.json();
		if (res.ok && body.status === 'deleted') classes.hash = body.hash;
		else if (!res.ok && body.status !== 'missing') {
			listStatus = `Delete failed: ${body.error ?? res.statusText}`;
			return;
		}
		listStatus = `Deleted class "${classId}" from classes.json`;
		await reload();
	}

	async function saveClassDoc(): Promise<boolean> {
		classSession.status = '';
		if (classSession.errors.length > 0) {
			classSession.status = 'Fix validation errors before saving.';
			return false;
		}
		const doc = classDraftToDefinition(classSession.draft);
		if (classSession.isNew && doc.id in classes.classes) {
			classSession.status = `A class with id "${doc.id}" already exists. Choose a different ID.`;
			return false;
		}
		if (!(await classSession.save(doc))) return false;
		classSession.originalId = doc.id;
		classSession.isNew = false;
		// Saved: the id is locked from here on.
		classSession.draft.idEdited = true;
		classSession.status = `Saved class "${doc.id}" into classes.json`;
		await reload();
		return true;
	}

	async function saveDeckDoc(): Promise<boolean> {
		deckSession.status = '';
		if (deckSession.errors.length > 0) {
			deckSession.status = 'Fix validation errors before saving.';
			return false;
		}
		const doc = deckDraftToDefinition(deckSession.draft);
		if ((deckSession.isNew || doc.id !== deckSession.originalId) && doc.id in decks.decks) {
			deckSession.status = `A deck with id "${doc.id}" already exists. Choose a different ID.`;
			return false;
		}
		if (!(await deckSession.save(doc))) return false;
		deckSession.originalId = doc.id;
		deckSession.isNew = false;
		deckSession.status = `Saved deck "${doc.id}" into decks.json`;
		await reload();
		return true;
	}
</script>

<svelte:window onkeydown={onKeyDown} onbeforeunload={(e) => { if (cardSession.dirty || deckSession.dirty || classSession.dirty || settingsDirty) e.preventDefault(); }} />

<main class="mx-auto max-w-7xl p-6">
	<header class="mb-6 flex items-center justify-between">
		<h1 class="text-2xl font-bold">Card Editor</h1>
		{#if listStatus && !cardSession.active && !deckSession.active && !classSession.active && !settingsActive && !balanceActive}<p class="text-sm text-amber-400" data-testid="list-status">{listStatus}</p>{/if}
		<div class="flex items-center gap-2">
			<button class="rounded bg-gray-700 px-4 py-2 text-sm font-semibold hover:bg-gray-600" data-testid="settings-nav" onclick={openSettings}>
				Settings
			</button>
			<button class="rounded bg-gray-700 px-4 py-2 text-sm font-semibold hover:bg-gray-600" data-testid="balance-nav" onclick={openBalance}>
				Balance
			</button>
			<button class="rounded bg-gray-700 px-4 py-2 text-sm font-semibold hover:bg-gray-600" data-testid="deck-builder-nav" onclick={() => { settingsActive = false; balanceActive = false; cardSession.active = false; classSession.active = false; deckSession.active = true; }}>
				Deck Builder
			</button>
			<button class="rounded bg-indigo-600 px-4 py-2 text-sm font-semibold hover:bg-indigo-500" onclick={() => { settingsActive = false; balanceActive = false; cardSession.create(); }}>
				+ New Card
			</button>
		</div>
	</header>

	{#if balanceActive}
		<section class="mb-4 flex items-center gap-3">
			<button class="text-sm text-gray-400 underline" onclick={() => (balanceActive = false)}>← Back to list</button>
			<h2 class="text-lg font-semibold">Balance Lab</h2>
		</section>
		<p class="mb-4 text-sm text-gray-500">Plays seeded AI-vs-AI battles headlessly, like <code>npm run balance</code>, and saves each run to balance-reports/.</p>
		<BalanceLab classes={classOptions} decks={deckOptions} />
	{:else if settingsActive}
		<section class="mb-4 flex items-center gap-3">
			<button class="text-sm text-gray-400 underline" onclick={closeSettings}>← Back to list</button>
			<h2 class="text-lg font-semibold">
				Settings
				{#if settingsDirty}<span class="ml-2 inline-block h-2 w-2 rounded-full bg-amber-400" title="Unsaved changes"></span>{/if}
			</h2>
			<button class="ml-auto rounded bg-green-600 px-4 py-1.5 text-sm font-semibold hover:bg-green-500 disabled:opacity-40" data-testid="save-settings" disabled={settingsErrors.length > 0} onclick={() => void saveSettingsDoc()}>Save Settings</button>
		</section>
		<p class="mb-3 text-sm text-gray-500">Saved to settings.json. The game server and client read it at startup, so restart the server and reload the client after saving.</p>
		{#if settingsStatus}<p class="mb-3 text-sm {settingsStatus.startsWith('Saved') ? 'text-green-400' : 'text-amber-400'}" data-testid="settings-status">{settingsStatus}</p>{/if}
		<div class="max-w-3xl">
			<SettingsForm bind:draft={settingsDraft} errors={settingsErrors} />
		</div>
	{:else if !cardSession.active && !deckSession.active && !classSession.active}
		<section class="mb-8">
			<h2 class="mb-3 text-lg font-semibold">Cards ({cardFile.cards.length})</h2>
			<div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
				{#each cardFile.cards as card, i (i)}
					<div class="group relative flex flex-col items-center rounded-lg border border-gray-700 bg-gray-800/40 p-3 hover:border-indigo-500">
						<button class="flex flex-col items-center" onclick={() => cardSession.edit(card, cardFile.hash)}>
							<img src={cardThumbUrl(card)} alt={card.name} class="h-32 w-auto rounded" />
							<span class="mt-2 text-sm font-medium">{card.name}</span>
							<span class="text-xs text-gray-500">action cost {card.actionCost}</span>
						</button>
						<button
							class="absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-xs opacity-0 transition-opacity group-hover:opacity-100 hover:bg-red-500/20 text-red-400"
							title="Delete card"
							data-testid="delete-card-{card.id}"
							onclick={() => void deleteCard(card)}
						>
							🗑
						</button>
					</div>
				{/each}
			</div>
		</section>

		<section class="mb-8">
			<h2 class="mb-3 flex items-center gap-3 text-lg font-semibold">
				Classes ({Object.keys(classes.classes).length})
				<button class="rounded bg-indigo-600 px-3 py-1 text-sm font-semibold hover:bg-indigo-500" data-testid="new-class" onclick={() => classSession.create()}>+ New Class</button>
			</h2>
			<ul class="list-inside list-disc text-sm text-gray-400">
				{#each Object.entries(classes.classes) as [classId, klass] (classId)}
					<li class="flex items-center gap-2">
						<span>{klass.name} <span class="text-gray-600">({classId} · {klass.classType} · {klass.maxHp}/{klass.energy}/{klass.handDraw} · {decks.decks[klass.defaultDeck]?.name ?? klass.defaultDeck})</span></span>
						<button class="rounded bg-gray-700 px-2 py-0.5 text-xs hover:bg-gray-600" data-testid="edit-class-{classId}" onclick={() => classSession.edit(canonicalClassToDefinition(classId, klass), classes.hash)}>Edit</button>
						<button class="rounded px-2 py-0.5 text-xs text-red-400 hover:bg-red-500/20 hover:text-red-300" title="Delete class {classId}" data-testid="delete-class-{classId}" onclick={() => void deleteClassEntry(classId)}>🗑</button>
					</li>
				{/each}
			</ul>
		</section>

		<section>
			<h2 class="mb-3 flex items-center gap-3 text-lg font-semibold">
				Decks ({Object.keys(decks.decks).length})
				<button class="rounded bg-indigo-600 px-3 py-1 text-sm font-semibold hover:bg-indigo-500" onclick={() => { deckSession.create(); deckBuilderVersion++; }}>+ New Deck</button>
			</h2>
			<ul class="list-inside list-disc text-sm text-gray-400">
				{#each Object.entries(decks.decks) as [deckId, deck], i (deckId)}
					<li class="flex items-center gap-2">
						<span>{deck.name} <span class="text-gray-600">({deckId} · {deck.cards.length} cards{defaultFor[deckId] ? ` · default for: ${defaultFor[deckId].join(', ')}` : ''})</span></span>
						<button class="rounded bg-gray-700 px-2 py-0.5 text-xs hover:bg-gray-600" data-testid="edit-deck-{deckId}" onclick={() => { deckSession.edit(canonicalDeckToDefinition(deckId, deck), decks.hash); deckBuilderVersion++; }}>Edit</button>
					<button class="rounded px-2 py-0.5 text-xs text-red-400 hover:bg-red-500/20 hover:text-red-300" title="Delete deck {deckId}" data-testid="delete-deck-{deckId}" onclick={() => void deleteDeckEntry(deckId)}>🗑</button>
					</li>
				{/each}
			</ul>
		</section>
	{:else if classSession.active}
		<section class="mb-4 flex items-center gap-3">
			<button class="text-sm text-gray-400 underline" onclick={() => classSession.discard()}>← Back to list</button>
			<h2 class="text-lg font-semibold">
				{classSession.isNew ? 'New Class' : `Editing: ${classSession.originalId}`}
				{#if classSession.dirty}<span class="ml-2 inline-block h-2 w-2 rounded-full bg-amber-400" title="Unsaved changes"></span>{/if}
			</h2>
			<button class="ml-auto rounded bg-green-600 px-4 py-1.5 text-sm font-semibold hover:bg-green-500 disabled:opacity-40" data-testid="save-class" disabled={classSession.errors.length > 0} onclick={() => void saveClassDoc()}>Save Class</button>
		</section>
		{#if classSession.status}<p class="mb-3 text-sm {classSession.status.startsWith('Saved') ? 'text-green-400' : 'text-amber-400'}">{classSession.status}</p>{/if}
		<div class="grid gap-6 lg:grid-cols-2">
			<ClassForm bind:draft={classSession.draft} errors={classSession.errors} decks={deckOptions} {portraits} idLocked={!classSession.isNew} />
			<div class="space-y-4">
				<ClassPreview draft={classSession.draft} />
				{#if classSession.errors.length > 0}
					<ErrorBanner errors={classSession.errors} title="{classSession.errors.length} validation error{classSession.errors.length === 1 ? '' : 's'}" testid="class-error-banner" />
				{/if}
			</div>
		</div>
	{:else if deckSession.active}
		<section class="mb-4 flex items-center gap-3">
			<button class="text-sm text-gray-400 underline" onclick={() => deckSession.discard()}>← Back to list</button>
			<h2 class="text-lg font-semibold">
				{deckSession.isNew ? 'New Deck' : `Editing: ${deckSession.originalId}`}
				{#if deckSession.dirty}<span class="ml-2 inline-block h-2 w-2 rounded-full bg-amber-400" title="Unsaved changes"></span>{/if}
			</h2>
			<button class="ml-auto rounded bg-green-600 px-4 py-1.5 text-sm font-semibold hover:bg-green-500 disabled:opacity-40" disabled={deckSession.errors.length > 0} onclick={() => void saveDeckDoc()}>Save Deck</button>
		</section>
		{#if deckSession.status}<p class="mb-3 text-sm {deckSession.status.startsWith('Saved') ? 'text-green-400' : 'text-amber-400'}">{deckSession.status}</p>{/if}
		{#if deckSession.errors.length > 0}
			<ErrorBanner errors={deckSession.errors} testid="deck-error-banner" />
		{/if}
		{#key deckBuilderVersion}
			<DeckBuilder cards={cardFile.cards} draft={deckSession.draft} onupdate={updateDeckDraft} />
		{/key}
	{:else}
		<section class="mb-4 flex items-center gap-3">
			<button class="text-sm text-gray-400 underline" onclick={discard}>← Back to list</button>
			<h2 class="text-lg font-semibold">
				{cardSession.isNew ? 'New Card' : `Editing: ${cardSession.originalId}`}
				{#if cardSession.dirty}<span class="ml-2 inline-block h-2 w-2 rounded-full bg-amber-400" title="Unsaved changes"></span>{/if}
			</h2>
			<div class="ml-auto flex items-center gap-2">
				<button class="rounded bg-green-600 px-4 py-1.5 text-sm font-semibold hover:bg-green-500 disabled:opacity-40" onclick={save}>Save</button>
				<button class="rounded bg-gray-700 px-3 py-1.5 text-sm hover:bg-gray-600" onclick={saveAsNew}>Save as new</button>
				<button class="rounded px-3 py-1.5 text-sm text-gray-400 hover:text-gray-200" onclick={discard}>Discard</button>
				{#if cardSession.dirty}
					<button class="px-1 text-xs text-gray-400 underline hover:text-gray-200" data-testid="view-diff" onclick={() => (showDiff = !showDiff)}>
						{showDiff ? 'Hide diff' : 'View diff'}
					</button>
				{/if}
			</div>
		</section>
		{#if cardSession.status}<p class="mb-3 text-sm {cardSession.status.startsWith('Saved') ? 'text-green-400' : 'text-amber-400'}">{cardSession.status}</p>{/if}
		{#if showDiff && cardSession.dirty}
			<div class="mb-3 max-h-72 overflow-auto rounded border border-gray-700 bg-gray-900 p-3" data-testid="diff-panel">
				<h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Unsaved changes</h3>
				<pre class="font-mono text-xs leading-5">{#each diff as line}<span class={line.type === 'added' ? 'text-green-400' : line.type === 'removed' ? 'text-red-400' : 'text-gray-500'}>{line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}{line.text}</span>{'\n'}{/each}</pre>
			</div>
		{/if}

		<div class="grid gap-6 lg:grid-cols-2">
			<div>
				<CardForm bind:draft={cardSession.draft} errors={cardSession.errors} {families} />
			</div>
			<div class="space-y-4">
				<CardPreview artFamily={cardSession.draft.artFamily} artTier={cardSession.draft.artTier} />
				{#if cardSession.errors.length > 0}
					<ErrorBanner errors={cardSession.errors} title="{cardSession.errors.length} validation error{cardSession.errors.length === 1 ? '' : 's'}" />
				{/if}
			</div>
		</div>
	{/if}
</main>
