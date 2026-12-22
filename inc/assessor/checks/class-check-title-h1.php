<?php
/**
 * URL Assessor check: checks title and h1.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

require_once __DIR__ . '/class-check-title.php';

class Tf_Assess_Check_Title_H1 extends Tf_Assess_Check_Title {

	public $name  = 'Title and H1';
	public $parts = array( 'title', 'h1' );
}
