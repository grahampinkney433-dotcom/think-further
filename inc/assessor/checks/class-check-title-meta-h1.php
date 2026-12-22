<?php
/**
 * URL Assessor check: checks title, meta description and h1.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

require_once __DIR__ . '/class-check-title.php';

class Tf_Assess_Check_Title_Meta_H1 extends Tf_Assess_Check_Title {

	public $name  = 'Title, meta description and H1';
	public $parts = array( 'title', 'meta', 'h1' );
}
