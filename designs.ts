export interface Design {
	readonly id: string;
	readonly name: string;
	readonly about: string;
	// CleanFrame's own settings. CleanFrame checks each value and ignores ones it does not know.
	readonly look: Readonly<Record<string, string>>;
}

export const DESIGNS: readonly Design[] = [
	{
		id: 'drift',
		name: 'Drift',
		about: 'List over a misty coast; the selected app springs forward',
		look: {layout: 'list', bg: 'photo', wall: 'misty', focus: 'type', apps: 'both', font: 'manrope'},
	},
	{
		id: 'marquee',
		name: 'Marquee',
		about: 'List of huge outlined names; the selected logo and name fill with orange',
		look: {layout: 'list', bg: 'dark', focus: 'type', apps: 'both', font: 'geist', controls: 'icons'},
	},
	{
		id: 'paper',
		name: 'Paper',
		about: 'Light, numbered list in a book typeface, like a contents page',
		look: {layout: 'list', bg: 'light', focus: 'type', apps: 'both', font: 'newsreader', controls: 'text'},
	},
	{
		id: 'ember',
		name: 'Ember',
		about: 'Dark list with a warm glow that follows your selection',
		look: {layout: 'list', bg: 'dark', focus: 'type', apps: 'both', font: 'allofriendly', controls: 'icons'},
	},
	{
		id: 'museum',
		name: 'Museum',
		about: 'Framed Red Fuji print with one row of icons',
		look: {layout: 'horizon', bg: 'photo', wall: 'fuji', frame: 'slim', border: 'paper', focus: 'solid', font: 'newsreader', controls: 'icons'},
	},
	{
		id: 'aurora',
		name: 'Aurora',
		about: 'Glass dock under the northern lights',
		look: {layout: 'dock', bg: 'photo', wall: 'aurora', focus: 'glass', material: 'frost', apps: 'both', font: 'allo', controls: 'icons'},
	},
];
