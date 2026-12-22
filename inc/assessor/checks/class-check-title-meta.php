<?php
/**
 * URL Assessor check: checks title and meta description.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

require_once __DIR__ . '/class-check-title.php';

class Tf_Assess_Check_Title_Meta extends Tf_Assess_Check_Title {

	public $name  = 'Title and meta description';
	public $parts = array( 'title', 'meta' );
}
