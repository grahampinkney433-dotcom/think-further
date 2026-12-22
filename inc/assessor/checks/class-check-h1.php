<?php
/**
 * URL Assessor check: checks one h1.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

require_once __DIR__ . '/class-check-title.php';

class Tf_Assess_Check_H1 extends Tf_Assess_Check_Title {

	public $name  = 'One H1';
	public $parts = array( 'h1' );
}
