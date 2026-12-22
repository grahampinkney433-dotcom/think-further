<?php
/**
 * Leads: the "send me a copy" form, its emails and the admin list.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Tools_Leads {

	/** Change this whenever the wording below changes. It is stored with every lead. */
	const CONSENT_VERSION = '2026-12-v1';
	const DAILY_LIMIT     = 5;

	public static function init() {
		add_action(
			'rest_api_init',
			function () {
				Alugence_Tools_Rest::route( '/leads', 'POST', array( __CLASS__, 'submit' ) );
			}
		);
		add_action( 'admin_post_alugence_tools_delete_lead', array( __CLASS__, 'delete' ) );
	}

	public static function consent_text() {
		return 'Alugence can also email me occasional AI advice and offers. I can unsubscribe at any time.';
	}

	public static function submit( WP_REST_Request $request ) {
		// Honeypot: tell bots it worked and store nothing.
		if ( '' !== trim( (string) $request->get_param( 'website' ) ) ) {
			return array( 'ok' => true );
		}

		$tool  = (string) $request->get_param( 'tool' );
		$name  = self::clean( $request->get_param( 'name' ) );
		$email = sanitize_email( (string) $request->get_param( 'email' ) );
		if ( ! isset( Alugence_Tools::registry()[ $tool ] ) ) {
			return Alugence_Tools_Rest::error( 'tool', 'Unknown tool.', 400 );
		}
		if ( ! $name ) {
			return Alugence_Tools_Rest::error( 'name', 'Please enter your name.', 422 );
		}
		if ( ! is_email( $email ) ) {
			return Alugence_Tools_Rest::error( 'email', 'Please enter a valid email address.', 422 );
		}

		// The server works out the verdict from fixed codes, so no free text reaches an email.
		$handlers = array(
			'decision-checker' => array( 'Alugence_Decision_Checker', 'lead' ),
			'quote-checker'    => array( 'Alugence_Quote_Checker', 'lead' ),
			'ad-spend-checker' => array( 'Alugence_Ad_Spend_Checker', 'lead' ),
		);
		$outcome  = call_user_func( $handlers[ $tool ], $request );
		if ( is_wp_error( $outcome ) ) {
			return $outcome;
		}
		if ( ! Alugence_Tools_Limits::take( 'leads', self::DAILY_LIMIT ) ) {
			return Alugence_Tools_Rest::error( 'limit', "You've sent several requests today. Please email us instead.", 429 );
		}

		$lead = self::store(
			array(
				'tool'      => $tool,
				'name'      => $name,
				'email'     => $email,
				'company'   => self::clean( $request->get_param( 'company' ) ),
				'verdict'   => $outcome['verdict'],
				'details'   => $outcome['details'],
				'marketing' => rest_sanitize_boolean( $request->get_param( 'marketing' ) ) ? 1 : 0,
			)
		);
		if ( ! $lead ) {
			return Alugence_Tools_Rest::error( 'store', "We couldn't save your details. Please try again, or email us.", 500 );
		}
		self::notify( $lead, $tool, $outcome['verdict'] );

		if ( ! empty( $outcome['later'] ) ) {
			call_user_func( $outcome['later'], $lead, $name, $email );
			return array( 'ok' => true, 'later' => true );
		}
		if ( ! empty( $outcome['subject'] ) && ! wp_mail( $email, $outcome['subject'], "Hello $name,\n\n" . $outcome['body'] . self::footer() ) ) {
			return Alugence_Tools_Rest::error( 'mail', "We saved your details, but the email didn't send. We'll be in touch.", 502 );
		}
		return array( 'ok' => true );
	}

	private static function clean( $value ) {
		$value = is_scalar( $value ) ? sanitize_text_field( (string) $value ) : '';
		return mb_substr( $value, 0, 120 );
	}

	public static function footer() {
		return "\n\nWant to talk it through? Book a discovery call:\n" . home_url( '/contact/' ) . "\n\nAlugence\n";
	}

	public static function store( $lead ) {
		global $wpdb;
		$ok = $wpdb->insert( // phpcs:ignore WordPress.DB
			Alugence_Tools_DB::table( 'leads' ),
			array_merge(
				$lead,
				array(
					'created_at'      => Alugence_Tools_DB::now(),
					'consent_version' => self::CONSENT_VERSION,
					'details'         => wp_json_encode( $lead['details'] ),
				)
			)
		);
		return $ok ? (int) $wpdb->insert_id : 0;
	}

	public static function set_verdict( $id, $verdict ) {
		global $wpdb;
		$wpdb->update( Alugence_Tools_DB::table( 'leads' ), array( 'verdict' => $verdict ), array( 'id' => (int) $id ) ); // phpcs:ignore WordPress.DB
	}

	private static function notify( $id, $tool, $verdict ) {
		$title = Alugence_Tools::registry()[ $tool ]['title'];
		wp_mail(
			Alugence_Tools_Settings::notify_email(),
			"New lead: $title",
			sprintf( "Tool: %s\nResult: %s\n\nView the record:\n%s\n", $title, $verdict, admin_url( 'admin.php?page=alugence-tools-leads&lead=' . $id ) )
		);
	}

	public static function delete() {
		$id = isset( $_POST['lead'] ) ? (int) $_POST['lead'] : 0;
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'Not allowed.', '', array( 'response' => 403 ) );
		}
		check_admin_referer( 'alugence_delete_lead_' . $id );
		global $wpdb;
		$wpdb->delete( Alugence_Tools_DB::table( 'leads' ), array( 'id' => $id ) ); // phpcs:ignore WordPress.DB
		wp_safe_redirect( admin_url( 'admin.php?page=alugence-tools-leads' ) );
		exit;
	}

	public static function render() {
		global $wpdb;
		$table    = Alugence_Tools_DB::table( 'leads' );
		$registry = Alugence_Tools::registry();
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- read-only screen.
		$id   = isset( $_GET['lead'] ) ? (int) $_GET['lead'] : 0;
		$page = isset( $_GET['paged'] ) ? max( 1, (int) $_GET['paged'] ) : 1;
		// phpcs:enable
		$title = function ( $slug ) use ( $registry ) {
			return isset( $registry[ $slug ] ) ? $registry[ $slug ]['title'] : $slug;
		};
		echo '<div class="wrap"><h1>Tool leads</h1>';

		if ( $id ) {
			$lead = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM $table WHERE id = %d", $id ), ARRAY_A ); // phpcs:ignore WordPress.DB
			echo '<p><a href="' . esc_url( admin_url( 'admin.php?page=alugence-tools-leads' ) ) . '">&larr; All leads</a></p>';
			if ( ! $lead ) {
				echo '<p>This lead no longer exists.</p></div>';
				return;
			}
			$details = json_decode( $lead['details'], true );
			$rows    = array(
				'Received (UTC)' => $lead['created_at'],
				'Tool'           => $title( $lead['tool'] ),
				'Name'           => $lead['name'],
				'Email'          => $lead['email'],
				'Company'        => $lead['company'],
				'Result'         => $lead['verdict'],
				'Details'        => $details ? implode( ', ', $details ) : '',
				'Marketing'      => $lead['marketing'] ? 'Agreed' : 'Not agreed. Only send what they asked for.',
				'Consent wording' => $lead['consent_version'],
			);
			echo '<table class="widefat striped" style="max-width:50rem"><tbody>';
			foreach ( $rows as $label => $value ) {
				printf( '<tr><th scope="row">%s</th><td>%s</td></tr>', esc_html( $label ), esc_html( $value ) );
			}
			echo '</tbody></table><form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" onsubmit="return confirm(\'Delete this lead for good?\')"><input type="hidden" name="action" value="alugence_tools_delete_lead"><input type="hidden" name="lead" value="' . (int) $id . '">';
			wp_nonce_field( 'alugence_delete_lead_' . $id );
			echo '<p><button class="button button-link-delete">Delete this lead</button></p></form></div>';
			return;
		}

		$per   = 50;
		$total = (int) $wpdb->get_var( "SELECT COUNT(*) FROM $table" ); // phpcs:ignore WordPress.DB
		$leads = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM $table ORDER BY id DESC LIMIT %d OFFSET %d", $per, ( $page - 1 ) * $per ), ARRAY_A ); // phpcs:ignore WordPress.DB
		if ( ! $leads ) {
			echo '<p>No leads yet.</p></div>';
			return;
		}
		echo '<table class="widefat striped"><thead><tr><th scope="col">Received (UTC)</th><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Company</th><th scope="col">Tool</th><th scope="col">Result</th><th scope="col">Marketing</th></tr></thead><tbody>';
		foreach ( $leads as $lead ) {
			printf(
				'<tr><td><a href="%s">%s</a></td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>',
				esc_url( admin_url( 'admin.php?page=alugence-tools-leads&lead=' . (int) $lead['id'] ) ),
				esc_html( $lead['created_at'] ),
				esc_html( $lead['name'] ),
				esc_html( $lead['email'] ),
				esc_html( $lead['company'] ),
				esc_html( $title( $lead['tool'] ) ),
				esc_html( $lead['verdict'] ),
				esc_html( $lead['marketing'] ? 'Yes' : 'No' )
			);
		}
		echo '</tbody></table>';
		$links = paginate_links(
			array(
				'base'    => admin_url( 'admin.php?page=alugence-tools-leads&paged=%#%' ),
				'format'  => '',
				'total'   => max( 1, (int) ceil( $total / $per ) ),
				'current' => $page,
			)
		);
		echo $links ? '<p>' . wp_kses_post( $links ) . '</p>' : '';
		echo '</div>';
	}
}
