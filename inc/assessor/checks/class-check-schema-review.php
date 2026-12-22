<?php
/**
 * URL Assessor check: checks Review markup used correctly.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Review extends Tf_Assess_Schema_Check {

	public $name  = 'Review markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'Review', 'types' => array( 'Review' ), 'required' => array( 'author.name|author.@id', 'itemReviewed', 'reviewRating.ratingValue|positiveNotes|negativeNotes' ), 'recommended' => array( 'datePublished', 'reviewBody|positiveNotes' ), 'missing' => 'warn' ),
		);
	}
}
