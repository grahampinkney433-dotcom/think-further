<?php
/**
 * URL Assessor check: checks Organization and WebSite markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Org_Website extends Tf_Assess_Schema_Check {

	public $name  = 'Organization and WebSite markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'Organization', 'types' => self::org_types(), 'required' => array( 'name', 'url' ), 'recommended' => array( 'logo', 'sameAs', 'contactPoint|email|telephone' ) ),
			array( 'label' => 'WebSite', 'types' => array( 'WebSite' ), 'required' => array( 'name', 'url' ), 'recommended' => array( 'alternateName' ), 'missing' => 'warn' ),
		);
	}
}
