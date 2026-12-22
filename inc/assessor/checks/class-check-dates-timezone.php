<?php
/**
 * URL Assessor check: checks published and updated times with a time zone.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

require_once __DIR__ . '/class-check-dates.php';

class Tf_Assess_Check_Dates_Timezone extends Tf_Assess_Check_Dates {

	public $name    = 'Dates with time zone';
	public $need_tz = true;
}
