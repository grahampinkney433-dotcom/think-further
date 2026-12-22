<?php
/**
 * URL Assessor check: checks Organization markup with editorial policies.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Organization extends Tf_Assess_Schema_Check {

	public $name  = 'Organization markup with policies';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'Organization', 'types' => self::org_types(), 'required' => array( 'name', 'url', 'logo' ), 'recommended' => array( 'sameAs', 'publishingPrinciples', 'correctionsPolicy|ethicsPolicy' ) ),
		);
	}
}
