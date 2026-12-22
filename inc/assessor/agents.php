<?php
/**
 * URL Assessor: crawlers checked against robots.txt.
 *
 * Verified against each vendor's own documentation on 22 December 2026:
 * - Google: https://developers.google.com/crawling/docs/crawlers-fetchers/overview-google-crawlers
 *   and .../google-common-crawlers (Googlebot; Google-Extended is a robots.txt token only).
 * - Bing: https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0
 * - OpenAI: https://developers.openai.com/api/docs/bots
 *   (GPTBot, OAI-SearchBot, ChatGPT-User; "robots.txt rules may not apply" to ChatGPT-User).
 * - Anthropic: https://support.claude.com/en/articles/8896518 (ClaudeBot, Claude-SearchBot, Claude-User).
 * - Perplexity: https://docs.perplexity.ai/docs/resources/perplexity-crawlers
 *   (PerplexityBot; Perplexity-User "generally ignores robots.txt rules").
 * - Apple: https://support.apple.com/en-us/119829 (Applebot; Applebot-Extended is a token only).
 *
 * Re-check these pages when you update the list; filter with `tf_assess_agents`.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

/**
 * @return array[] token => [ owner, role (search|ai-search|training|user), note ]
 */
function tf_assess_agents() {
	$agents = array(
		'Googlebot'         => array( 'Google', 'search', 'Google Search crawler.' ),
		'Bingbot'           => array( 'Microsoft', 'search', 'Bing crawler, which also feeds Copilot answers.' ),
		'OAI-SearchBot'     => array( 'OpenAI', 'ai-search', 'Decides whether pages can appear in ChatGPT search results.' ),
		'Claude-SearchBot'  => array( 'Anthropic', 'ai-search', 'Improves search results for Claude users.' ),
		'PerplexityBot'     => array( 'Perplexity', 'ai-search', 'Surfaces and links sites in Perplexity results.' ),
		'Applebot'          => array( 'Apple', 'ai-search', 'Powers search in Siri, Spotlight and Safari.' ),
		'GPTBot'            => array( 'OpenAI', 'training', 'Collects content that may be used to train OpenAI models.' ),
		'ClaudeBot'         => array( 'Anthropic', 'training', 'Collects content that may be used to train Anthropic models.' ),
		'Google-Extended'   => array( 'Google', 'training', 'Token only: controls use for Gemini training and grounding, not Google Search.' ),
		'Applebot-Extended' => array( 'Apple', 'training', 'Token only: controls use for training Apple foundation models.' ),
		'ChatGPT-User'      => array( 'OpenAI', 'user', 'Fetches pages when a ChatGPT user asks. OpenAI says robots.txt rules may not apply.' ),
		'Claude-User'       => array( 'Anthropic', 'user', 'Fetches pages when a Claude user asks.' ),
		'Perplexity-User'   => array( 'Perplexity', 'user', 'Fetches pages when a Perplexity user asks. Perplexity says it generally ignores robots.txt.' ),
	);
	return function_exists( 'apply_filters' ) ? apply_filters( 'tf_assess_agents', $agents ) : $agents;
}
