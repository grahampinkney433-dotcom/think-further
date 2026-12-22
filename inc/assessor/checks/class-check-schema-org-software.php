<?php
/**
 * URL Assessor check: checks Organization and SoftwareApplication markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Org_Software extends Tf_Assess_Schema_Check {

	public $name  = 'Organization and SoftwareApplication markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'Organization', 'types' => self::org_types(), 'required' => array( 'name', 'url' ), 'recommended' => array( 'logo', 'sameAs' ) ),
			array( 'label' => 'SoftwareApplication', 'types' => self::software_types(), 'required' => array( 'name' ), 'recommended' => array( 'applicationCategory', 'operatingSystem', 'offers' ), 'missing' => 'warn' ),
		);
	}
}
