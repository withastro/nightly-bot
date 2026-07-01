// @ts-check

const ORG = 'withastro';
const HOURS_25 = 25 * 60 * 60 * 1000;

await fetchSecurityReports();

async function fetchSecurityReports() {
	try {
		console.log('Fetching advisories from the GitHub API...');
		const response = await fetch(
			`https://api.github.com/orgs/${ORG}/security-advisories?per_page=100`,
			{
				headers: {
					Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
					Accept: 'application/vnd.github+json',
					'X-GitHub-Api-Version': '2022-11-28',
				},
			},
		);

		if (!response.ok) {
			throw new Error(`GitHub API error: ${response.status} ${response.statusText}`);
		}

		const advisories = await response.json();
		const now = Date.now();
		const newReports = [];
		const needTriage = [];
		const drafts = [];

		for (const advisory of advisories) {
			const createdAt = new Date(advisory.created_at).getTime();
			const timeSinceCreation = now - createdAt;

			// New reports from last 25 hours
			if (timeSinceCreation <= HOURS_25) {
				newReports.push(advisory);
			} else if (advisory.state === 'triage') {
				needTriage.push(advisory);
			} else if (advisory.state === 'draft') {
				drafts.push(advisory);
			}
		}

		if (newReports.length === 0 && needTriage.length === 0 && drafts.length === 0) {
			console.log('No security advisories to notify about.');
			return;
		} else {
			console.log(
				`Found advisories: ${newReports.length} new, ${needTriage.length} need triage, ${drafts.length} drafts`,
			);
		}

		await notifyDiscord({
			title: '🤖 Security Bulletin',
			description: 'Here’s your daily security update:',
			accent: newReports.length > 0 ? 'danger' : needTriage.length > 0 ? 'caution' : undefined,
			fields: [
				{
					name: 'New reports',
					value: newReports.length ? toFieldValue(newReports) : 'No new reports today. ✅',
				},
				{
					name: 'Need triage',
					value: needTriage.length ? toFieldValue(needTriage) : 'All reports triaged! ✅',
				},
				...(drafts.length
					? [
							{
								name: 'Unpublished drafts',
								value: toFieldValue(drafts),
							},
						]
					: []),
			],
		});
	} catch (error) {
		console.error(error);
		await notifyDiscord({
			title: '⚠️ Security Bulletin Error',
			description:
				'An error occurred while fetching security reports.\n\n[See GitHub Actions logs for details](https://github.com/withastro/nightly-bot/actions)',
			accent: 'danger',
		});
		process.exit(1);
	}
}

/**
 * Send a notification message to Discord.
 * @param {DiscordEmbedConfig} options
 */
export async function notifyDiscord(options) {
	const DISCORD_WEBHOOK = process.env.DISCORD_WEBHOOK;
	if (!DISCORD_WEBHOOK) {
		throw new Error('DISCORD_WEBHOOK environment variable not defined.');
	}
	console.log('Sending Discord notification...');
	const response = await fetch(DISCORD_WEBHOOK, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(
			/** @satisfies {DiscordEmbedFieldConfig} */ ({
				allowed_mentions: { parse: ['everyone'] },
				embeds: [
					{
						color:
							options.accent &&
							{ success: 3066993, danger: 15548997, caution: 15105570, highlight: 10036203 }[
								options.accent
							],
						title: options.title,
						description: options.description,
						fields: options.fields ?? [],
					},
				],
			}),
		),
	});
	if (!response.ok) {
		throw new Error(
			`Failed to send Discord notification: ${response.status} ${response.statusText}`,
		);
	}
	console.log('Discord notification sent successfully.');
}

/**
 * Format a list of security advisories as a single string suitable for a Discord embed field value.
 * @param {PartialGitHubSecurityAdvisory[]} advisories
 * @returns {string}
 */
function toFieldValue(advisories) {
	let truncated = 0;
	let list = advisories.map(advisoryListItem).reduce((acc, curr) => {
		const result = acc + '\n' + curr;
		// Discord has a 1024 character limit for field values, so we truncate if necessary.
		// We use 1000 to leave some buffer for the "and X more" footer.
		if (result.length > 1000) {
			truncated++;
			return acc;
		}
		return result;
	}, '');
	if (truncated > 0) {
		list += `\n...and ${truncated} more.`;
	}
	return list;
}

/**
 * Format a security advisory as a markdown list item.
 * @param {PartialGitHubSecurityAdvisory} advisory
 * @returns {string}
 */
function advisoryListItem({ severity, summary, html_url }) {
	return `- ${severityEmoji(severity)} [${summary}](<${html_url}>)`;
}

/**
 * Get a emoji icon to represent a GitHub severity level.
 * @param {GitHubSeverity} severity
 * @returns {string}
 */
function severityEmoji(severity) {
	switch (severity) {
		case 'low':
			return '⚪';
		case 'medium':
			return '🟡';
		case 'high':
			return '🟠';
		case 'critical':
			return '🔴';
		default:
			return '';
	}
}

/**
 * @typedef {'low' | 'medium' | 'high' | 'critical' | null} GitHubSeverity
 * @typedef {{ severity: GitHubSeverity; summary: string; html_url: string }} PartialGitHubSecurityAdvisory
 */

/**
 * @typedef {{
		accent?: 'success' | 'danger' | 'caution' | 'highlight';
		title: string;
		description?: string;
		fields?: Array<{
				name: string;
				value: string;
				inline?: boolean;
		}>;
}} DiscordEmbedConfig
 */

/**
 * @typedef {{
		allowed_mentions: {
				parse?: Array<'everyone' | 'roles' | 'users'>;
				roles?: string[];
				users?: string[];
				replied_user?: boolean;
		};
		embeds?: Array<{
				title: string;
				description: string | undefined;
				color: number | undefined;
				thumbnail?: { url: string; };
				fields: Array<{ name: string; value: string; inline?: boolean; }>;
		}>;
}} DiscordEmbedFieldConfig
	*/
